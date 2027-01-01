import { describe, it, expect, beforeEach, vi } from 'vitest';

vi.mock('../../mobile/src/services/api.js', async () => {
  return await import('../mocks/api.mock.js');
});

import { getDatabase, setAppSetting } from '../../mobile/src/services/db.js';
import { joinSharedGroup, setMobileLocalDemoMode, syncMobileWithCloud } from '../../mobile/src/services/sync.js';
import { apiMockState } from '../mocks/api.mock.js';

describe('Tier 3: Mobile Pipeline — Secure Storage + Cloud Sync + Race Guard', () => {
  let db;

  beforeEach(async () => {
    setMobileLocalDemoMode(false);
    db = await getDatabase();
    await setAppSetting('sync_group_id', '1');
    await setAppSetting('member_role', 'treasurer');
  });

  it('keeps local demo changes off the API', async () => {
    setMobileLocalDemoMode(true);
    try {
      const result = await syncMobileWithCloud();
      expect(result).toMatchObject({ success: false, demoMode: true });
      expect(apiMockState.pushed).toHaveLength(0);
    } finally {
      setMobileLocalDemoMode(false);
    }
  });

  it('shows the API reason when SHG access is rejected', async () => {
    apiMockState.loginError = Object.assign(new Error('Invalid group credentials.'), { status: 401 });

    await expect(joinSharedGroup('123456', '654321'))
      .rejects.toThrow('Invalid group credentials.');
  });

  it('establishes an API session with role credentials and SHG details', async () => {
    apiMockState.loginError = null;
    apiMockState.loginResult = {
      accessToken: 'generated-access-token',
      refreshToken: 'generated-refresh-token',
      role: 'treasurer',
      financialKey: 'test-financial-key',
      canViewFinancials: true,
      group: {
        id: 1,
        shgCode: '123456',
        name: 'Sakhi Group',
        village: 'Ranchi',
        meetingDay: 'Thursday',
        weeklySaving: 100,
        interestRate: 2,
        lateFine: 10,
        maxLoanMultiple: 3
      }
    };

    await joinSharedGroup('123456', '654321', {
      role: 'treasurer',
      roleId: 'treasurer',
      rolePassword: 'secret'
    });

    expect(apiMockState.loginArgs).toEqual({
      shgCode: '123456',
      pin: '654321',
      role: 'treasurer',
      roleId: 'treasurer',
      rolePassword: 'secret'
    });
  });

  it('requires a linked roster record when signing in as a normal member', async () => {
    apiMockState.loginError = null;
    apiMockState.loginResult = {
      accessToken: 'member-access-token',
      refreshToken: 'member-refresh-token',
      role: 'member',
      memberSyncId: null,
      canViewFinancials: false,
      financialKey: null,
      group: {
        id: 1,
        shgCode: '123456',
        name: 'Sakhi Group',
        village: 'Ranchi',
        meetingDay: 'Thursday',
        weeklySaving: 100,
        interestRate: 2,
        lateFine: 10,
        maxLoanMultiple: 3
      }
    };

    await expect(joinSharedGroup('123456', '654321', {
      role: 'member',
      memberName: 'Sita Hansda',
      memberPin: '112233'
    })).rejects.toThrow('Member sign-in was not linked to a roster record.');
  });

  it('T3.MS.01 - Cloud sync writes group-scoped records through the authenticated API', async () => {
    // Create an unsynced meeting
    await db.runAsync(`
      INSERT INTO meetings (group_id, meeting_number, date, total_attendance, total_savings, total_repayments, status, synced)
      VALUES (1, 2, '2026-11-24', 10, 1000, 0, 'locked', 0);
    `);

    const result = await syncMobileWithCloud();
    expect(result.success).toBe(true);
    expect(apiMockState.pushed.some((record) => record.table_name === 'meetings')).toBe(true);
    expect(apiMockState.pushed.every((record) => record.group_id === 1)).toBe(true);
  });

  it('T3.MS.02 - Missing API session halts sync and preserves local records as unsynced', async () => {
    apiMockState.hasSession = false;

    await db.runAsync(`
      INSERT INTO meetings (group_id, meeting_number, date, total_attendance, total_savings, total_repayments, status, synced)
      VALUES (1, 3, '2026-11-24', 10, 1000, 0, 'locked', 0);
    `);

    const result = await syncMobileWithCloud();
    expect(result.success).toBe(false);
    expect(result.unauthorized).toBe(true);

    // Meeting must remain unsynced
    const unsynced = await db.getAllAsync('SELECT * FROM meetings WHERE synced = 0;');
    expect(unsynced.some(m => m.meeting_number === 3)).toBe(true);
  });

  it('T3.MS.03 - Selective sync ID tracking prevents in-flight race condition from marking untransmitted records', async () => {
    // 1. Initial unsynced meeting #10
    const m1Res = await db.runAsync(`
      INSERT INTO meetings (group_id, meeting_number, date, total_attendance, total_savings, total_repayments, status, synced)
      VALUES (1, 10, '2026-11-10', 8, 800, 0, 'locked', 0);
    `);
    const transmittedId = m1Res.lastInsertRowId;

    let newOfflineId = null;
    apiMockState.onPush = async () => {
      const m2Res = await db.runAsync(`
        INSERT INTO meetings (group_id, meeting_number, date, total_attendance, total_savings, total_repayments, status, synced)
        VALUES (1, 11, '2026-11-17', 9, 900, 0, 'locked', 0);
      `);
      newOfflineId = m2Res.lastInsertRowId;
    };

    const result = await syncMobileWithCloud();
    expect(result.success).toBe(true);

    const m10 = (await db.getAllAsync('SELECT * FROM meetings WHERE id = ?;', [transmittedId]))[0];
    const m11 = (await db.getAllAsync('SELECT * FROM meetings WHERE id = ?;', [newOfflineId]))[0];

    expect(m10.synced).toBe(1); // Transmitted meeting marked synced
    expect(m11.synced).toBe(0); // Concurrent offline meeting remains unsynced
  });

  it('maps remote audit_log entity/entity_id and ignores unknown columns on pull', async () => {
    apiMockState.records = [
      {
        table_name: 'audit_log',
        sync_id: 'remote-audit-1',
        payload: {
          action: 'ADD_MEMBER',
          entity: 'members',
          entity_id: 7,
          details: '{"name":"Sita"}',
          timestamp: '2026-12-13T08:00:00.000Z',
          actor: 'President',
          unknown_cloud_field: 'ignore-me'
        },
        refs: { groupId: 'group-1' },
        updated_at: '2026-12-13T08:00:00.000Z'
      }
    ];

    const result = await syncMobileWithCloud();
    expect(result.success).toBe(true);
    expect(result.receivedCount).toBe(1);

    const rows = await db.getAllAsync('SELECT * FROM audit_log WHERE sync_id = ?;', ['remote-audit-1']);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      action: 'ADD_MEMBER',
      table_name: 'members',
      record_id: 7,
      actor: 'President'
    });
  });
});
