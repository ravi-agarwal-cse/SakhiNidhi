import './env.js';
import { randomBytes } from 'node:crypto';
import { connectDatabase, closeDatabase } from './db.js';
import {
  encryptSecret,
  hashSecret,
  requirePassword,
  requirePin,
  requireString
} from './security.js';

function readSeedCredentials() {
  const useTestDefaults = process.env.AUTH_TESTING_MODE === 'true'
    && ['development', 'test'].includes(process.env.NODE_ENV);
  const defaultValue = (value) => useTestDefaults ? value : '';
  const testPassword = '12345678901234567890';
  const groupCode = requireString(process.env.SEED_GROUP_CODE || defaultValue('123456'), 'SEED_GROUP_CODE', { min: 6, max: 6 });
  if (!/^\d{6}$/.test(groupCode)) throw new Error('SEED_GROUP_CODE must contain exactly 6 digits.');
  const groupPin = requirePin(process.env.SEED_GROUP_PIN || defaultValue('123456'), 'SEED_GROUP_PIN');
  const memberPin = requirePin(process.env.SEED_MEMBER_PIN || defaultValue('123456'), 'SEED_MEMBER_PIN');
  const users = ['PRESIDENT', 'TREASURER', 'SACHIV'].map((role) => ({
    role: role.toLowerCase(),
    loginId: requireString(
      process.env[`SEED_${role}_LOGIN_ID`] || defaultValue(role.toLowerCase()),
      `SEED_${role}_LOGIN_ID`,
      { min: 3, max: 80 }
    ).toUpperCase(),
    password: requirePassword(
      process.env[`SEED_${role}_PASSWORD`] || defaultValue(testPassword),
      `SEED_${role}_PASSWORD`
    )
  }));
  return { groupCode, groupPin, memberPin, users };
}

function dateDaysAgo(days, now) {
  const date = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
  return date.toISOString().slice(0, 10);
}

function syncDoc(groupId, tableName, syncId, payload, refs, updatedAt) {
  return {
    groupId,
    table_name: tableName,
    sync_id: syncId,
    payload,
    refs,
    updated_at: updatedAt,
    _deleted: false
  };
}

async function upsertSyncDoc(db, collectionName, document, resetExisting) {
  await db.collection(collectionName).updateOne(
    { groupId: document.groupId, sync_id: document.sync_id },
    resetExisting ? { $set: document } : { $setOnInsert: document },
    { upsert: true }
  );
}

async function main() {
  const credentials = readSeedCredentials();
  const resetExisting = process.argv.includes('--reset-existing');
  if (resetExisting && process.env.SEED_RESET_CONFIRM_CODE !== credentials.groupCode) {
    throw new Error('Set SEED_RESET_CONFIRM_CODE to the target group code to confirm the reset.');
  }
  if (resetExisting && !process.env.MONGODB_DATABASE) {
    throw new Error('MONGODB_DATABASE is required for a scoped seed reset.');
  }
  const encryptionKey = process.env.DATA_ENCRYPTION_KEY;
  if (!/^[a-fA-F0-9]{64}$/.test(encryptionKey || '')) {
    throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hexadecimal characters.');
  }
  const db = await connectDatabase(process.env.MONGODB_URI, process.env.MONGODB_DATABASE);
  try {
    const groups = db.collection('groups');
    let group = await groups.findOne({ shgCode: credentials.groupCode });
    if (resetExisting && !group) {
      throw new Error(`Group ${credentials.groupCode} was not found; no seed data was changed.`);
    }
    if (!group || resetExisting) {
      const now = new Date();
      const payload = {
        name: 'Sakhi Mandal, Jamshedpur block',
        village: 'Sundarnagar, East Singhbhum',
        meeting_day: 'Thursday',
        weekly_saving: 100,
        interest_rate: 2,
        late_fine: 10,
        max_loan_multiple: 3,
        created_at: new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString()
      };
      const seedGroup = {
        name: payload.name,
        village: payload.village,
        meetingDay: payload.meeting_day,
        weeklySaving: payload.weekly_saving,
        interestRate: payload.interest_rate,
        lateFine: payload.late_fine,
        maxLoanMultiple: payload.max_loan_multiple,
        pinHash: await hashSecret(credentials.groupPin),
        payload,
        refs: {},
        updated_at: now,
        active: true,
        failedAttempts: 0
      };
      if (group) {
        await groups.updateOne({ _id: group._id }, { $set: seedGroup });
        group = await groups.findOne({ _id: group._id });
      } else {
        const result = await groups.insertOne({
          ...seedGroup,
          shgCode: credentials.groupCode,
          financialKeyEncrypted: encryptSecret(randomBytes(32).toString('base64'), encryptionKey),
          sync_id: `group:${credentials.groupCode}`,
          createdAt: now
        });
        group = await groups.findOne({ _id: result.insertedId });
      }
    }

    const memberNames = [
      ['Sita Hansda', 'leader', '#1B6B4A'],
      ['Parvati Murmu', 'treasurer', '#E8892B'],
      ['Malati Soren', 'sachiv', '#2563EB'],
      ['Sumitra Tudu', 'member', '#7C3AED'],
      ['Birbaha Hembram', 'member', '#DB2777'],
      ['Jasmani Mundu', 'member', '#059669'],
      ['Sukurmani Purty', 'member', '#D97706'],
      ['Salomi Soy', 'member', '#475569'],
      ['Champa Samad', 'member', '#0284C7'],
      ['Mani Gagrai', 'member', '#9333EA']
    ];
    const memberIds = memberNames.map((_, index) => `seed:members:${index + 1}`);
    const now = new Date();
    const createdAt = new Date(now.getTime() - 90 * 24 * 60 * 60 * 1000).toISOString();
    for (let index = 0; index < memberNames.length; index += 1) {
      const [name, role, avatar_color] = memberNames[index];
      await upsertSyncDoc(db, 'members', syncDoc(
        group._id,
        'members',
        memberIds[index],
        { name, role, avatar_color, active: true, joined_date: createdAt },
        { groupId: `group:${credentials.groupCode}` },
        now
      ), resetExisting);
    }

    const meetingIds = [];
    const attendanceCount = { present: 0, absent: 0 };
    for (let week = 1; week <= 12; week += 1) {
      const meetingId = `seed:meetings:${week}`;
      const date = dateDaysAgo((12 - week) * 7, now);
      meetingIds.push(meetingId);
      await upsertSyncDoc(db, 'meetings', syncDoc(
        group._id,
        'meetings',
        meetingId,
        { meeting_number: week, meeting_date: date, is_locked: true, locked_at: `${date}T12:00:00.000Z` },
        { groupId: `group:${credentials.groupCode}` },
        now
      ), resetExisting);
      for (let memberIndex = 0; memberIndex < memberNames.length; memberIndex += 1) {
        const isAbsent = memberIndex === ((week - 1) % memberNames.length);
        const status = isAbsent ? 'absent' : 'present';
        attendanceCount[status] += 1;
        await upsertSyncDoc(db, 'attendance', syncDoc(
          group._id,
          'attendance',
          `seed:attendance:${week}:${memberIndex + 1}`,
          { status, date },
          { meetingId, memberId: memberIds[memberIndex] },
          now
        ), resetExisting);
        if (!isAbsent) {
          await upsertSyncDoc(db, 'savings', syncDoc(
            group._id,
            'savings',
            `seed:savings:${week}:${memberIndex + 1}`,
            { amount: 100, date, reversed: false },
            { groupId: `group:${credentials.groupCode}`, meetingId, memberId: memberIds[memberIndex] },
            now
          ), resetExisting);
        }
      }
    }

    const loans = [
      { id: 'seed:loans:1', member: 0, principal: 4000, purpose: 'livestock', status: 'active', tenure: 5, ago: 60, dueIn: 90, repayments: 3, amount: 880, principalPaid: 800, interestPaid: 80 },
      { id: 'seed:loans:2', member: 2, principal: 2500, purpose: 'farming', status: 'active', tenure: 4, ago: 45, dueIn: 75, repayments: 2, amount: 675, principalPaid: 625, interestPaid: 50 },
      { id: 'seed:loans:3', member: 5, principal: 2000, purpose: 'shop', status: 'paid', tenure: 3, ago: 75, dueIn: -5, repayments: 1, amount: 2120, principalPaid: 2000, interestPaid: 120 },
      { id: 'seed:loans:4', member: 6, principal: 3000, purpose: 'tools', status: 'overdue', tenure: 4, ago: 60, dueIn: -14, repayments: 1, amount: 810, principalPaid: 750, interestPaid: 60 }
    ];
    let repaymentNumber = 0;
    for (const loan of loans) {
      const disbursedDate = dateDaysAgo(loan.ago, now);
      const dueDate = loan.dueIn >= 0
        ? new Date(now.getTime() + loan.dueIn * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
        : dateDaysAgo(-loan.dueIn, now);
      await upsertSyncDoc(db, 'loans', syncDoc(
        group._id,
        'loans',
        loan.id,
        {
          principal: loan.principal,
          purpose: loan.purpose,
          interest_rate: 2,
          tenure_months: loan.tenure,
          status: loan.status,
          disbursed_date: disbursedDate,
          due_date: dueDate
        },
        { groupId: `group:${credentials.groupCode}`, memberId: memberIds[loan.member] },
        now
      ), resetExisting);
      for (let index = 1; index <= loan.repayments; index += 1) {
        repaymentNumber += 1;
        await upsertSyncDoc(db, 'repayments', syncDoc(
          group._id,
          'repayments',
          `seed:repayments:${repaymentNumber}`,
          {
            amount: loan.amount,
            principal_paid: loan.principalPaid,
            interest_paid: loan.interestPaid,
            fine_paid: 0,
            date: dateDaysAgo(loan.ago - index * 18, now),
            reversed: false
          },
          { groupId: `group:${credentials.groupCode}`, loanId: loan.id, memberId: memberIds[loan.member], meetingId: null },
          now
        ), resetExisting);
      }
    }
    await upsertSyncDoc(db, 'fines', syncDoc(
      group._id,
      'fines',
      'seed:fines:1',
      { amount: 20, reason: 'Late loan repayment fine (2 weeks)', date: dateDaysAgo(0, now) },
      { groupId: `group:${credentials.groupCode}`, meetingId: meetingIds[11], memberId: memberIds[6] },
      now
    ), resetExisting);
    await upsertSyncDoc(db, 'auditLogs', syncDoc(
      group._id,
      'audit_log',
      'seed:audit:1',
      {
        action: 'SEED_DEMO_DATA',
        entity: 'groups',
        entity_id: null,
        details: JSON.stringify({ membersCount: 10, meetingsCount: 12, loansCount: 4 }),
        actor: 'System Seeder',
        timestamp: now.toISOString()
      },
      { groupId: `group:${credentials.groupCode}` },
      now
    ), resetExisting);

    for (const account of credentials.users) {
      const loginIdNormalized = account.loginId.toLowerCase();
      const passwordHash = await hashSecret(account.password);
      const accountFields = {
        loginId: account.loginId,
        loginIdNormalized,
        passwordHash,
        active: true,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: now
      };
      const accountUpdate = resetExisting
        ? {
          $set: accountFields,
          $setOnInsert: { groupId: group._id, role: account.role, createdAt: now }
        }
        : {
          $setOnInsert: {
            groupId: group._id,
            role: account.role,
            loginId: account.loginId,
            loginIdNormalized,
            passwordHash,
            active: true,
            failedAttempts: 0,
            createdAt: now
          }
        };
      await db.collection('users').updateOne(
        { groupId: group._id, role: account.role, loginIdNormalized },
        accountUpdate,
        { upsert: true }
      );
    }
    const sitaName = memberNames[0][0];
    await db.collection('users').updateOne(
      { groupId: group._id, role: 'member', memberSyncId: memberIds[0] },
      {
        ...(resetExisting ? {
          $set: {
            memberName: sitaName,
            memberNameNormalized: sitaName.toLocaleLowerCase(),
            pinHash: await hashSecret(credentials.memberPin),
            active: true,
            failedAttempts: 0,
            lockedUntil: null,
            updatedAt: now
          },
          $setOnInsert: { groupId: group._id, role: 'member', memberSyncId: memberIds[0], createdAt: now }
        } : {
          $setOnInsert: {
            groupId: group._id,
            role: 'member',
            memberSyncId: memberIds[0],
            memberName: sitaName,
            memberNameNormalized: sitaName.toLocaleLowerCase(),
            pinHash: await hashSecret(credentials.memberPin),
            active: true,
            failedAttempts: 0,
            createdAt: now
          }
        })
      },
      { upsert: true }
    );
    if (resetExisting) {
      await db.collection('users').updateMany(
        { groupId: group._id },
        { $inc: { sessionVersion: 1 }, $set: { failedAttempts: 0, lockedUntil: null } }
      );
      const revokedSessions = await db.collection('sessions').deleteMany({ groupId: group._id });
      console.log(`Reset existing seed records and revoked sessions for group ${credentials.groupCode}.`);
      const seedCollections = ['members', 'meetings', 'attendance', 'savings', 'loans', 'repayments', 'fines', 'auditLogs'];
      const seedCounts = {};
      for (const collectionName of seedCollections) {
        seedCounts[collectionName] = await db.collection(collectionName).countDocuments({
          groupId: group._id,
          sync_id: /^seed:/
        });
      }
      const seededOfficerCount = await db.collection('users').countDocuments({
        groupId: group._id,
        role: { $in: credentials.users.map((account) => account.role) },
        loginIdNormalized: { $in: credentials.users.map((account) => account.loginId.toLowerCase()) }
      });
      const seededMemberCount = await db.collection('users').countDocuments({
        groupId: group._id,
        role: 'member',
        memberSyncId: memberIds[0]
      });
      console.log(`Verified seed counts: ${JSON.stringify({
        groups: await groups.countDocuments({ _id: group._id }),
        ...seedCounts,
        users: seededOfficerCount + seededMemberCount,
        activeSessionsRemaining: await db.collection('sessions').countDocuments({ groupId: group._id }),
        sessionsRevoked: revokedSessions.deletedCount
      })}`);
    }
    console.log(`Seed complete: ${10} members, ${12} meetings, ${attendanceCount.present + attendanceCount.absent} attendance records, ${repaymentNumber} repayments, and ${loans.length} loans.`);
  } finally {
    await closeDatabase();
  }
}

main().catch((error) => {
  console.error('Database seed failed:', error.message);
  process.exitCode = 1;
});
