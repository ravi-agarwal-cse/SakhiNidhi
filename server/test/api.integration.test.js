import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { ObjectId } from 'mongodb';
import { connectDatabase, closeDatabase } from '../src/db.js';
import { createApp } from '../src/app.js';
import { encryptSecret, hashSecret } from '../src/security.js';

const mongoUri = process.env.MONGODB_TEST_URI;

test('API rotates sessions and keeps synced records scoped and idempotent', {
  skip: !mongoUri && 'Set MONGODB_TEST_URI to run MongoDB integration coverage.'
}, async (t) => {
  const dbName = `sakhinidhi_test_${process.pid}_${Date.now()}`;
  const db = await connectDatabase(mongoUri, dbName);
  const jwtSecret = 'integration-test-jwt-secret-with-32-bytes';
  const encryptionKey = 'a'.repeat(64);
  const groupId = new ObjectId();
  const otherGroupId = new ObjectId();
  const president = {
    _id: new ObjectId(),
    groupId,
    role: 'president',
    loginId: 'president-test',
    loginIdNormalized: 'president-test',
    passwordHash: await hashSecret('integration-password-123'),
    active: true,
    lockedUntil: new Date(Date.now() + 15 * 60 * 1000)
  };
  await db.collection('groups').insertMany([
    {
      _id: groupId,
      shgCode: '123456',
      pinHash: await hashSecret('123456'),
      active: true,
      name: 'Test SHG',
      payload: { name: 'Test SHG' },
      financialKeyEncrypted: encryptSecret('test-financial-key', encryptionKey),
      sync_id: 'group:123456',
      updated_at: new Date()
    },
    {
      _id: otherGroupId,
      shgCode: '654321',
      pinHash: await hashSecret('654321'),
      active: true,
      name: 'Other SHG',
      payload: { name: 'Other SHG' },
      sync_id: 'group:654321',
      updated_at: new Date()
    }
  ]);
  await db.collection('users').insertOne(president);
  await db.collection('members').insertOne({
    groupId: otherGroupId,
    table_name: 'members',
    sync_id: 'member:other-group',
    payload: { name: 'Not visible' },
    refs: {},
    updated_at: new Date()
  });
  await db.collection('members').insertOne({
    groupId,
    table_name: 'members',
    sync_id: 'member:test',
    payload: { name: 'Test Member', active: true },
    refs: { groupId: 'group:123456' },
    updated_at: new Date()
  });

  const httpServer = createServer();
  const io = new SocketServer(httpServer);
  httpServer.on('request', createApp({
    db,
    jwtSecret,
    encryptionKey,
    corsOrigins: [],
    io,
    authTestingMode: true
  }));
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${httpServer.address().port}`;

  t.after(async () => {
    await new Promise((resolve) => io.close(resolve));
    await db.dropDatabase();
    await closeDatabase();
  });

  async function request(path, { token, ...options } = {}) {
    const response = await fetch(`${origin}${path}`, {
      ...options,
      headers: {
        ...(options.body ? { 'Content-Type': 'application/json' } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...options.headers
      },
      body: options.body ? JSON.stringify(options.body) : undefined
    });
    return {
      status: response.status,
      body: response.status === 204 ? null : await response.json()
    };
  }

  for (let attempt = 0; attempt < 11; attempt += 1) {
    const failedLogin = await request('/api/auth/login', {
      method: 'POST',
      body: { shgCode: '000000', pin: '123456', role: 'president', roleId: 'missing', rolePassword: 'wrong-password' }
    });
    assert.equal(failedLogin.status, 401);
  }

  const login = await request('/api/auth/login', {
    method: 'POST',
    body: {
      shgCode: '123456',
      pin: '123456',
      role: 'president',
      roleId: president.loginId,
      rolePassword: 'integration-password-123'
    }
  });
  assert.equal(login.status, 200);
  assert.equal(JSON.stringify(login.body).includes('integration-password-123'), false);
  assert.equal(login.body.pinHash, undefined);
  assert.equal(login.body.passwordHash, undefined);
  const storedSession = await db.collection('sessions').findOne();
  assert.notEqual(storedSession.tokenHash, login.body.refreshToken);
  const concurrentLogin = await request('/api/auth/login', {
    method: 'POST',
    body: {
      shgCode: '123456',
      pin: '123456',
      role: 'president',
      roleId: president.loginId,
      rolePassword: 'integration-password-123'
    }
  });
  assert.equal(concurrentLogin.status, 200);
  assert.equal((await request('/api/auth/session', { token: login.body.accessToken })).status, 200);
  assert.equal((await request('/api/auth/session', { token: concurrentLogin.body.accessToken })).status, 200);

  const firstRefresh = await request('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: login.body.refreshToken }
  });
  assert.equal(firstRefresh.status, 200);
  assert.notEqual(firstRefresh.body.refreshToken, login.body.refreshToken);
  assert.equal((await request('/api/auth/refresh', {
    method: 'POST',
    body: { refreshToken: login.body.refreshToken }
  })).status, 401);

  const record = {
    tableName: 'members',
    syncId: 'member:test',
    payload: { name: 'Test Member', active: true },
    refs: { groupId: 'group:123456' }
  };
  const pushPath = '/api/sync/push';
  assert.equal((await request(pushPath, {
    method: 'POST',
    token: firstRefresh.body.accessToken,
    body: { records: [record] }
  })).status, 200);
  record.payload.name = 'Updated Member';
  assert.equal((await request(pushPath, {
    method: 'POST',
    token: firstRefresh.body.accessToken,
    body: { records: [record] }
  })).status, 200);
  assert.equal(await db.collection('members').countDocuments({ groupId, sync_id: 'member:test' }), 1);

  const crossGroupWrite = await request(pushPath, {
    method: 'POST',
    token: firstRefresh.body.accessToken,
    body: {
      records: [{
        ...record,
        syncId: 'member:forbidden',
        refs: { groupId: 'group:654321' }
      }]
    }
  });
  assert.equal(crossGroupWrite.status, 400);

  const member = {
    groupId,
    role: 'member',
    memberSyncId: 'member:test',
    memberName: 'Updated Member',
    memberNameNormalized: 'updated member',
    pinHash: await hashSecret('789012'),
    active: true
  };
  await db.collection('users').insertOne(member);
  const memberLogin = await request('/api/auth/login', {
    method: 'POST',
    body: {
      shgCode: '123456',
      pin: '123456',
      role: 'member',
      memberName: member.memberName,
      memberPin: '789012'
    }
  });
  assert.equal(memberLogin.status, 200);
  const plainFinancialWrite = await request(pushPath, {
    method: 'POST',
    token: memberLogin.body.accessToken,
    body: {
      records: [{
        tableName: 'members',
        syncId: 'member:test',
        payload: { aadhaar_number: '123456789012', aadhaar_doc: 'data:image/jpeg;base64,dGVzdA==' },
        refs: { groupId: 'group:123456', memberId: 'member:test' }
      }]
    }
  });
  assert.equal(plainFinancialWrite.status, 200);
  const storedMemberAfterUpload = await db.collection('members').findOne({ groupId, sync_id: 'member:test' });
  assert.match(storedMemberAfterUpload.payload.aadhaar_number, /^enc:v1:/);
  assert.match(storedMemberAfterUpload.payload.aadhaar_doc, /^enc:v1:/);
  const ownMemberWrite = await request(pushPath, {
    method: 'POST',
    token: memberLogin.body.accessToken,
    body: {
      records: [{
        tableName: 'members',
        syncId: 'member:test',
        payload: { ckyc_number: 'CKYC-JH-123456' },
        refs: { groupId: 'group:123456', memberId: 'member:test' }
      }]
    }
  });
  assert.equal(ownMemberWrite.status, 200);
  const storedMember = await db.collection('members').findOne({ groupId, sync_id: 'member:test' });
  assert.match(storedMember.payload.ckyc_number, /^enc:v1:/);
  assert.equal(storedMember.payload.aadhaar_number, storedMemberAfterUpload.payload.aadhaar_number);
  assert.equal(storedMember.payload.name, 'Updated Member');
  const otherMemberWrite = await request(pushPath, {
    method: 'POST',
    token: memberLogin.body.accessToken,
    body: {
      records: [{
        tableName: 'members',
        syncId: 'member:other',
        payload: { aadhaar_number: 'enc:v1:encrypted' },
        refs: { groupId: 'group:123456', memberId: 'member:other' }
      }]
    }
  });
  assert.equal(otherMemberWrite.status, 403);

  const pull = await request('/api/sync/pull', { token: firstRefresh.body.accessToken });
  assert.equal(pull.status, 200);
  assert.equal(pull.body.records.some((item) => item.sync_id === 'member:other-group'), false);

  const credentialChange = await request('/api/auth/credentials', {
    method: 'PUT',
    token: firstRefresh.body.accessToken,
    body: {
      currentCredential: 'integration-password-123',
      newCredential: 'new-integration-password-456'
    }
  });
  assert.equal(credentialChange.status, 204);
  assert.equal((await request('/api/auth/session', { token: firstRefresh.body.accessToken })).status, 401);
  const storedPresident = await db.collection('users').findOne({ _id: president._id });
  assert.match(storedPresident.passwordHash, /^\$argon2id\$/);
  assert.notEqual(storedPresident.passwordHash, 'new-integration-password-456');
});
