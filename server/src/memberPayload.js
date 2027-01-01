import { createCipheriv, createHash, pbkdf2Sync, randomBytes } from 'node:crypto';
import { decryptSecret, HttpError } from './security.js';

const FINANCIAL_FIELDS = [
  'aadhaar_number',
  'pan_number',
  'account_number',
  'ckyc_number',
  'bank_name',
  'ifsc_code',
  'photo_doc',
  'aadhaar_doc',
  'pan_doc',
  'signature_doc',
  'bank_passbook_doc'
];
const HASH_FIELDS = new Set(['aadhaar_number', 'pan_number', 'account_number', 'ckyc_number']);
const ENCRYPTED_PREFIX = 'enc:v1:';
const HASH_PREFIX_OUT = 'sha256:';
const HASH_PREFIX = 'sakhinidhi:financial-hash:v1:';
const SALT_PREFIX = 'sakhinidhi:financial-key:v1:';

function encryptFinanceValue(value, financialKey, groupId) {
  const iv = randomBytes(16);
  const key = pbkdf2Sync(
    Buffer.from(financialKey, 'utf8'),
    Buffer.from(`${SALT_PREFIX}${groupId || 1}`, 'utf8'),
    100000,
    32,
    'sha256'
  );
  const cipher = createCipheriv('aes-256-cbc', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return `${ENCRYPTED_PREFIX}${iv.toString('base64')}.${ciphertext.toString('base64')}`;
}

function hashFinanceValue(value, financialKey, groupId) {
  const normalized = String(value).replace(/\s+/g, '').trim().toUpperCase();
  return `${HASH_PREFIX_OUT}${createHash('sha256')
    .update(`${HASH_PREFIX}${financialKey}:${groupId || 1}:${normalized}`, 'utf8')
    .digest('hex')}`;
}

export function encryptMemberFinancialPayload(payload, group, encryptionKey) {
  const next = { ...payload };
  const fieldsToEncrypt = FINANCIAL_FIELDS.filter((field) =>
    next[field] !== undefined && next[field] !== null && next[field] !== ''
  );
  if (!fieldsToEncrypt.length) return next;

  const financialKey = group.financialKeyEncrypted
    ? decryptSecret(group.financialKeyEncrypted, encryptionKey)
    : null;
  if (!financialKey) throw new HttpError(503, 'Member document encryption is unavailable.');
  const groupId = Number(next.group_id) || 1;

  for (const field of fieldsToEncrypt) {
    const value = next[field];
    if (typeof value !== 'string') {
      throw new HttpError(400, `Member field "${field}" must be a plain text value for server encryption.`);
    }
    if (value.startsWith(ENCRYPTED_PREFIX)) continue;
    next[field] = encryptFinanceValue(value, financialKey, groupId);
    if (HASH_FIELDS.has(field)) {
      next[`${field}_hash`] = hashFinanceValue(value, financialKey, groupId);
    }
  }
  next.financial_data_encrypted = true;
  return next;
}
