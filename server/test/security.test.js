import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptSecret,
  encryptSecret,
  hashSecret,
  issueAccessToken,
  requirePassword,
  requirePin,
  verifyAccessToken,
  verifySecret
} from '../src/security.js';

test('Argon2id hashes passwords and PINs with independent salts', async () => {
  const first = await hashSecret('correct horse battery staple');
  const second = await hashSecret('correct horse battery staple');
  assert.notEqual(first, second);
  assert.notEqual(first, 'correct horse battery staple');
  assert.equal(await verifySecret(first, 'correct horse battery staple'), true);
  assert.equal(await verifySecret(first, 'incorrect'), false);
});

test('credential validators enforce password and numeric PIN constraints', () => {
  assert.equal(requirePassword('long-enough-password').length, 20);
  assert.equal(requirePin('123456'), '123456');
  assert.throws(() => requirePassword('short'), /at least 12 characters/);
  assert.throws(() => requirePin('1234'), /6-12 digits/);
});

test('access tokens are signed, scoped, and expire', () => {
  const user = { _id: 'user-1', groupId: 'group-1', role: 'president' };
  const secret = 'x'.repeat(32);
  const token = issueAccessToken(user, secret, 1000000);
  assert.equal(verifyAccessToken(token, secret, 1000001).sub, 'user-1');
  assert.throws(() => verifyAccessToken(token, 'y'.repeat(32), 1000001), /Authentication required/);
  assert.throws(() => verifyAccessToken(token, secret, 2000000), /Session expired/);
});

test('MongoDB-held financial key can be encrypted and authenticated', () => {
  const key = 'a'.repeat(64);
  const value = 'group-financial-key';
  const encrypted = encryptSecret(value, key);
  assert.notEqual(encrypted.ciphertext, Buffer.from(value).toString('base64'));
  assert.equal(decryptSecret(encrypted, key), value);
  assert.throws(() => decryptSecret(encrypted, 'b'.repeat(64)));
});
