import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { ObjectId } from 'mongodb';
import { createApp } from '../src/app.js';
import { hashSecret } from '../src/security.js';

async function startApp(authTestingMode, db = { collection: () => ({ findOne: async () => null }) }) {
  const io = { use() {}, on() {} };
  const app = createApp({
    db,
    jwtSecret: 'integration-test-jwt-secret-with-32-bytes',
    encryptionKey: 'a'.repeat(64),
    corsOrigins: [],
    io,
    authTestingMode
  });
  const server = createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    origin: `http://127.0.0.1:${server.address().port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

async function loginResponse(origin) {
  return fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      shgCode: '123456',
      pin: '123456',
      role: 'president',
      roleId: 'president',
      rolePassword: '12345678901234567890'
    })
  });
}

async function loginStatus(origin) {
  const response = await loginResponse(origin);
  return response.status;
}

test('only explicitly enabled test mode bypasses sign-in rate limiting', async (t) => {
  const testApp = await startApp(true);
  const protectedApp = await startApp(false);
  t.after(async () => {
    await Promise.all([testApp.close(), protectedApp.close()]);
  });

  const testStatuses = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    testStatuses.push(await loginStatus(testApp.origin));
  }
  assert.deepEqual(testStatuses, Array(11).fill(401));

  const protectedStatuses = [];
  for (let attempt = 0; attempt < 301; attempt += 1) {
    protectedStatuses.push(await loginStatus(protectedApp.origin));
  }
  assert.deepEqual(protectedStatuses.slice(0, 300), Array(300).fill(401));
  assert.equal(protectedStatuses[300], 429);
});

test('production rate limiting accepts forwarded client IPs from the proxy', async (t) => {
  const app = await startApp(false);
  t.after(() => app.close());

  const response = await fetch(`${app.origin}/api/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Forwarded-For': '203.0.113.42'
    },
    body: JSON.stringify({
      shgCode: '123456',
      pin: '123456',
      role: 'president',
      roleId: 'president',
      rolePassword: '12345678901234567890'
    })
  });

  assert.equal(response.status, 401);
});

test('test mode bypasses account lockout without changing production behavior', async (t) => {
  const groupId = new ObjectId();
  const user = {
    _id: new ObjectId(),
    groupId,
    role: 'president',
    loginId: 'PRESIDENT',
    loginIdNormalized: 'president',
    passwordHash: await hashSecret('12345678901234567890'),
    active: true,
    lockedUntil: new Date(Date.now() + 15 * 60 * 1000)
  };
  const group = {
    _id: groupId,
    shgCode: '123456',
    pinHash: await hashSecret('123456'),
    active: true,
    name: 'Test SHG'
  };
  const sessions = [];
  const db = {
    collection(name) {
      if (name === 'groups') return { findOne: async () => group };
      if (name === 'users') return {
        findOne: async () => user,
        updateOne: async () => ({})
      };
      if (name === 'sessions') return {
        insertOne: async (session) => {
          sessions.push(session);
          return {};
        }
      };
      throw new Error(`Unexpected collection: ${name}`);
    }
  };
  const testApp = await startApp(true, db);
  const protectedApp = await startApp(false, db);
  t.after(async () => {
    await Promise.all([testApp.close(), protectedApp.close()]);
  });

  const firstLogin = await loginResponse(testApp.origin);
  assert.equal(firstLogin.status, 200);
  assert.equal(await loginStatus(protectedApp.origin), 429);
  const secondLogin = await loginResponse(testApp.origin);
  assert.equal(secondLogin.status, 200);
  const firstSession = await firstLogin.json();
  const secondSession = await secondLogin.json();
  assert.notEqual(firstSession.refreshToken, secondSession.refreshToken);
  assert.equal(firstSession.user.loginId, 'PRESIDENT');
  assert.equal(sessions.length, 2);

  user.lockedUntil = null;
  const successfulProductionLogins = [];
  for (let attempt = 0; attempt < 11; attempt += 1) {
    successfulProductionLogins.push((await loginResponse(protectedApp.origin)).status);
  }
  assert.deepEqual(successfulProductionLogins, Array(11).fill(200));
  assert.equal(sessions.length, 13);

  for (const session of [firstSession, secondSession]) {
    const currentSession = await fetch(`${testApp.origin}/api/auth/session`, {
      headers: { Authorization: `Bearer ${session.accessToken}` }
    });
    assert.equal(currentSession.status, 200);
  }
});
