import test from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createHash, pbkdf2Sync } from 'node:crypto';
import { encryptSecret } from '../src/security.js';
import { encryptMemberFinancialPayload } from '../src/memberPayload.js';

function decryptClientCompatibleValue(value, financialKey, groupId) {
  const [ivText, ciphertextText] = value.slice('enc:v1:'.length).split('.');
  const key = pbkdf2Sync(
    financialKey,
    `sakhinidhi:financial-key:v1:${groupId}`,
    100000,
    32,
    'sha256'
  );
  const decipher = createDecipheriv('aes-256-cbc', key, Buffer.from(ivText, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(ciphertextText, 'base64')),
    decipher.final()
  ]).toString('utf8');
}

function clientCompatibleHash(value, financialKey, groupId) {
  const normalized = value.replace(/\s+/g, '').trim().toUpperCase();
  return `sha256:${createHash('sha256')
    .update(`sakhinidhi:financial-hash:v1:${financialKey}:${groupId}:${normalized}`, 'utf8')
    .digest('hex')}`;
}

test('member KYC uploads are encrypted compatibly with mobile before MongoDB storage', () => {
  const encryptionKey = 'a'.repeat(64);
  const financialKey = 'shared-test-financial-key';
  const group = {
    financialKeyEncrypted: encryptSecret(financialKey, encryptionKey)
  };
  const payload = {
    group_id: 1,
    aadhaar_number: '1234 5678 9012',
    aadhaar_doc: 'data:image/jpeg;base64,dGVzdA==',
    ckyc_status: 'pending'
  };

  const stored = encryptMemberFinancialPayload(payload, group, encryptionKey);

  assert.match(stored.aadhaar_number, /^enc:v1:/);
  assert.match(stored.aadhaar_doc, /^enc:v1:/);
  assert.equal(stored.aadhaar_number_hash, clientCompatibleHash('1234 5678 9012', financialKey, 1));
  assert.equal(decryptClientCompatibleValue(stored.aadhaar_number, financialKey, 1), payload.aadhaar_number);
  assert.equal(decryptClientCompatibleValue(stored.aadhaar_doc, financialKey, 1), payload.aadhaar_doc);
  assert.equal(stored.ckyc_status, 'pending');
  assert.equal(payload.aadhaar_number, '1234 5678 9012');

  const update = encryptMemberFinancialPayload(
    { ...stored, name: 'Updated Member' },
    group,
    encryptionKey
  );
  assert.equal(update.aadhaar_number, stored.aadhaar_number);
  assert.equal(update.aadhaar_doc, stored.aadhaar_doc);
  assert.equal(update.name, 'Updated Member');
});

test('member KYC upload refuses plaintext when the group key cannot be opened', () => {
  assert.throws(
    () => encryptMemberFinancialPayload({ aadhaar_doc: 'data:image/jpeg;base64,dGVzdA==' }, {}, 'a'.repeat(64)),
    /Member document encryption is unavailable/
  );
});
