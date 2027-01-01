import './env.js';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomBytes, webcrypto } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { connectDatabase, closeDatabase } from './db.js';
import {
  decryptSecret,
  encryptSecret,
  hashSecret,
  requirePassword,
  requirePin,
  requireString
} from './security.js';

const COLLECTIONS = {
  members: 'members',
  meetings: 'meetings',
  attendance: 'attendance',
  savings: 'savings',
  loans: 'loans',
  repayments: 'repayments',
  fines: 'fines',
  audit_log: 'auditLogs'
};
const FINANCIAL_FIELDS = [
  'aadhaar_number', 'pan_number', 'account_number', 'ckyc_number', 'bank_name',
  'ifsc_code', 'photo_doc', 'aadhaar_doc', 'pan_doc', 'signature_doc',
  'bank_passbook_doc'
];
const HASHED_FINANCIAL_FIELDS = ['aadhaar_number', 'pan_number', 'account_number', 'ckyc_number'];
const FINANCE_ENC_PREFIX = 'enc:v1:';

async function deriveFinanceKey(secret, groupId) {
  const encoder = new TextEncoder();
  const material = await webcrypto.subtle.importKey(
    'raw',
    encoder.encode(secret),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return webcrypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: encoder.encode(`sakhinidhi:financial-key:v1:${groupId}`),
      iterations: 100000,
      hash: 'SHA-256'
    },
    material,
    { name: 'AES-CBC', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

export async function protectImportedMemberPayload(payload, financialKey, sourceGroupId, targetGroupId) {
  const next = { ...payload };
  for (const field of HASHED_FINANCIAL_FIELDS) delete next[`${field}_hash`];
  const encoder = new TextEncoder();
  const sourceKey = await deriveFinanceKey(financialKey, sourceGroupId);
  const targetKey = sourceGroupId === targetGroupId
    ? sourceKey
    : await deriveFinanceKey(financialKey, targetGroupId);
  let hasFinancialData = false;
  for (const field of FINANCIAL_FIELDS) {
    const value = next[field];
    if (value === undefined || value === null || value === '') continue;
    if (typeof value !== 'string' && typeof value !== 'number') {
      throw new Error(`Cannot safely import invalid financial field "${field}".`);
    }
    let plaintext = String(value);
    if (plaintext.startsWith(FINANCE_ENC_PREFIX)) {
      const body = plaintext.slice(FINANCE_ENC_PREFIX.length);
      const separator = body.indexOf('.');
      const iv = Buffer.from(body.slice(0, separator), 'base64');
      const ciphertext = Buffer.from(body.slice(separator + 1), 'base64');
      if (separator < 1 || iv.length !== 16 || !ciphertext.length || ciphertext.length % 16 !== 0) {
        throw new Error(`Cannot safely import malformed encrypted field "${field}".`);
      }
      const decrypted = await webcrypto.subtle.decrypt(
        { name: 'AES-CBC', iv },
        sourceKey,
        ciphertext
      );
      plaintext = new TextDecoder().decode(decrypted);
    }
    const iv = randomBytes(16);
    const encrypted = await webcrypto.subtle.encrypt(
      { name: 'AES-CBC', iv },
      targetKey,
      encoder.encode(plaintext)
    );
    next[field] = `${FINANCE_ENC_PREFIX}${iv.toString('base64')}.${Buffer.from(encrypted).toString('base64')}`;
    hasFinancialData = true;
    if (HASHED_FINANCIAL_FIELDS.includes(field)) {
      const normalized = plaintext.replace(/\s+/g, '').trim().toUpperCase();
      next[`${field}_hash`] = `sha256:${createHash('sha256')
        .update(`sakhinidhi:financial-hash:v1:${financialKey}:${targetGroupId}:${normalized}`)
        .digest('hex')}`;
    }
  }
  if (hasFinancialData) next.financial_data_encrypted = true;
  else delete next.financial_data_encrypted;
  return next;
}

async function main() {
  const inputPath = process.argv[2];
  if (!inputPath) throw new Error('Usage: npm run db:import -- <supabase-export.json>');
  const groupId = process.env.MIGRATION_GROUP_ID;
  if (!groupId) throw new Error('MIGRATION_GROUP_ID must match the exported Supabase group ID.');
  const groupPin = requirePin(process.env.MIGRATION_GROUP_PIN, 'MIGRATION_GROUP_PIN');
  const loginId = requireString(
    process.env.MIGRATION_PRESIDENT_LOGIN_ID || '',
    'MIGRATION_PRESIDENT_LOGIN_ID',
    { min: 3, max: 80 }
  ).toUpperCase();
  const password = requirePassword(process.env.MIGRATION_PRESIDENT_PASSWORD || '', 'MIGRATION_PRESIDENT_PASSWORD');
  const encryptionKey = process.env.DATA_ENCRYPTION_KEY;
  if (!/^[a-fA-F0-9]{64}$/.test(encryptionKey || '')) {
    throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hexadecimal characters.');
  }
  const exported = JSON.parse(await readFile(inputPath, 'utf8'));
  if (!Array.isArray(exported.groups) || !Array.isArray(exported.sync_records)) {
    throw new Error('Export must contain groups and sync_records arrays.');
  }
  const oldGroup = exported.groups.find((group) => String(group.id) === String(groupId));
  if (!oldGroup) throw new Error('The selected group ID was not found in the export.');
  const shgCode = String(oldGroup.shg_code || '');
  if (!/^\d{6}$/.test(shgCode)) throw new Error('The selected group must have a six-digit shg_code.');
  const sourceRecords = exported.sync_records.filter((record) => String(record.group_id) === String(groupId));
  if (!sourceRecords.some((record) => record.table_name === 'groups')) {
    throw new Error('The export is missing the selected group sync record.');
  }
  const hasEncryptedFinancialData = sourceRecords.some((record) =>
    record.table_name === 'members' &&
    FINANCIAL_FIELDS.some((field) =>
      typeof record.payload?.[field] === 'string' &&
      record.payload[field].startsWith(FINANCE_ENC_PREFIX)
    )
  );
  if (hasEncryptedFinancialData &&
    (typeof oldGroup.financial_key !== 'string' || !oldGroup.financial_key)) {
    throw new Error('The selected group has encrypted member data but no financial_key; export the key before importing.');
  }
  const exportedFinancialKey = typeof oldGroup.financial_key === 'string' && oldGroup.financial_key
    ? oldGroup.financial_key
    : null;
  const now = new Date();
  const db = await connectDatabase(process.env.MONGODB_URI, process.env.MONGODB_DATABASE);
  try {
    const existingGroup = await db.collection('groups').findOne({ shgCode });
    if (existingGroup && existingGroup.migrationSource !== 'supabase') {
      throw new Error('The selected SHG code already belongs to a different MongoDB group.');
    }
    const existingFinancialKey = existingGroup
      ? decryptSecret(existingGroup.financialKeyEncrypted, encryptionKey)
      : null;
    if (exportedFinancialKey && existingFinancialKey && exportedFinancialKey !== existingFinancialKey) {
      throw new Error('The existing imported group has a different financial key; refusing to overwrite access.');
    }
    const key = exportedFinancialKey || existingFinancialKey || randomBytes(32).toString('base64');
    const groupPayloadRecord = sourceRecords.find((record) => record.table_name === 'groups');
    const groupPayload = groupPayloadRecord.payload || {
      name: oldGroup.name,
      village: oldGroup.village,
      meeting_day: oldGroup.meeting_day,
      weekly_saving: oldGroup.weekly_saving,
      interest_rate: oldGroup.interest_rate,
      late_fine: oldGroup.late_fine,
      max_loan_multiple: oldGroup.max_loan_multiple,
      created_at: oldGroup.created_at
    };
    const group = {
      shgCode,
      name: oldGroup.name || groupPayload.name || 'Sakhi SHG',
      village: oldGroup.village || groupPayload.village || '',
      meetingDay: oldGroup.meeting_day || groupPayload.meeting_day || 'Thursday',
      weeklySaving: Number(oldGroup.weekly_saving ?? groupPayload.weekly_saving) || 100,
      interestRate: Number(oldGroup.interest_rate ?? groupPayload.interest_rate) || 2,
      lateFine: Number(oldGroup.late_fine ?? groupPayload.late_fine) || 10,
      maxLoanMultiple: Number(oldGroup.max_loan_multiple ?? groupPayload.max_loan_multiple) || 3,
      pinHash: await hashSecret(groupPin),
      financialKeyEncrypted: encryptSecret(key, encryptionKey),
      sync_id: groupPayloadRecord.sync_id || `group:${shgCode}`,
      payload: groupPayload,
      refs: {},
      updated_at: new Date(groupPayloadRecord.updated_at || now),
      createdAt: new Date(oldGroup.created_at || now),
      active: true,
      failedAttempts: 0,
      migrationSource: 'supabase'
    };
    await db.collection('groups').updateOne(
      { shgCode },
      { $setOnInsert: group },
      { upsert: true }
    );
    const targetGroup = await db.collection('groups').findOne({ shgCode });
    const counts = {};
    for (const record of sourceRecords) {
      if (record.table_name === 'groups') continue;
      const collectionName = COLLECTIONS[record.table_name];
      if (!collectionName || typeof record.sync_id !== 'string' || !record.payload) continue;
      const document = {
        groupId: targetGroup._id,
        table_name: record.table_name,
        sync_id: record.sync_id,
        payload: record.table_name === 'members'
          ? await protectImportedMemberPayload(
              record.payload,
              key,
              Number(oldGroup.id) || 1,
              1
            )
          : record.payload,
        refs: record.refs || {},
        updated_at: new Date(record.updated_at || now),
        _deleted: Boolean(record.payload._deleted)
      };
      await db.collection(collectionName).updateOne(
        { groupId: targetGroup._id, sync_id: record.sync_id },
        { $setOnInsert: document },
        { upsert: true }
      );
      counts[record.table_name] = (counts[record.table_name] || 0) + 1;
    }
    await db.collection('users').updateOne(
      { groupId: targetGroup._id, role: 'president', loginIdNormalized: loginId.toLowerCase() },
      {
        $setOnInsert: {
          groupId: targetGroup._id,
          role: 'president',
          loginId,
          loginIdNormalized: loginId.toLowerCase(),
          passwordHash: await hashSecret(password),
          active: true,
          failedAttempts: 0,
          createdAt: now
        }
      },
      { upsert: true }
    );
    console.log(`Imported group ${shgCode}; imported records by collection: ${JSON.stringify(counts)}.`);
    console.log('Legacy role and member credentials were not imported; reset them with the new President account.');
  } finally {
    await closeDatabase();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error('Supabase export import failed:', error.message);
    process.exitCode = 1;
  });
}
