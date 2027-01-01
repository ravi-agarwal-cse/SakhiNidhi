import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decryptFinanceValue,
  hashFinanceValue,
  protectMemberPayload
} from '../../src/lib/financeCrypto.js';
import { protectImportedMemberPayload } from '../src/import-supabase-export.js';

test('import re-encrypts legacy member data for the API local group ID', async () => {
  const financialKey = 'legacy-financial-key';
  const legacy = await protectMemberPayload(
    { aadhaar_number: '0001 2345 6789' },
    financialKey,
    7
  );

  const imported = await protectImportedMemberPayload(legacy, financialKey, 7, 1);

  assert.equal(imported.financial_data_encrypted, true);
  assert.equal(await decryptFinanceValue(imported.aadhaar_number, financialKey, 1), '0001 2345 6789');
  assert.equal(imported.aadhaar_number_hash, await hashFinanceValue('0001 2345 6789', financialKey, 1));
});

test('import encrypts legacy plaintext financial fields and removes stale hashes', async () => {
  const financialKey = 'new-financial-key';
  const imported = await protectImportedMemberPayload(
    {
      account_number: '000042',
      account_number_hash: 'sha256:stale'
    },
    financialKey,
    7,
    1
  );

  assert.equal(await decryptFinanceValue(imported.account_number, financialKey, 1), '000042');
  assert.equal(imported.account_number_hash, await hashFinanceValue('000042', financialKey, 1));
});
