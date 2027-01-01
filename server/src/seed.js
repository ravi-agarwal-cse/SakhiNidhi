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
  const groupCode = requireString(process.env.SEED_GROUP_CODE || '', 'SEED_GROUP_CODE', { min: 6, max: 6 });
  if (!/^\d{6}$/.test(groupCode)) throw new Error('SEED_GROUP_CODE must contain exactly 6 digits.');
  const groupPin = requirePin(process.env.SEED_GROUP_PIN, 'SEED_GROUP_PIN');
  const memberPin = requirePin(process.env.SEED_MEMBER_PIN, 'SEED_MEMBER_PIN');
  const users = ['PRESIDENT', 'TREASURER', 'SACHIV'].map((role) => ({
    role: role.toLowerCase(),
    loginId: requireString(process.env[`SEED_${role}_LOGIN_ID`] || '', `SEED_${role}_LOGIN_ID`, { min: 3, max: 80 }),
    password: requirePassword(process.env[`SEED_${role}_PASSWORD`] || '', `SEED_${role}_PASSWORD`)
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

async function upsertSyncDoc(db, collectionName, document) {
  await db.collection(collectionName).updateOne(
    { groupId: document.groupId, sync_id: document.sync_id },
    { $setOnInsert: document },
    { upsert: true }
  );
}

async function main() {
  const credentials = readSeedCredentials();
  const encryptionKey = process.env.DATA_ENCRYPTION_KEY;
  if (!/^[a-fA-F0-9]{64}$/.test(encryptionKey || '')) {
    throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hexadecimal characters.');
  }
  const db = await connectDatabase(process.env.MONGODB_URI, process.env.MONGODB_DATABASE);
  try {
    const groups = db.collection('groups');
    let group = await groups.findOne({ shgCode: credentials.groupCode });
    if (!group) {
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
      const result = await groups.insertOne({
        shgCode: credentials.groupCode,
        name: payload.name,
        village: payload.village,
        meetingDay: payload.meeting_day,
        weeklySaving: payload.weekly_saving,
        interestRate: payload.interest_rate,
        lateFine: payload.late_fine,
        maxLoanMultiple: payload.max_loan_multiple,
        pinHash: await hashSecret(credentials.groupPin),
        financialKeyEncrypted: encryptSecret(randomBytes(32).toString('base64'), encryptionKey),
        sync_id: `group:${credentials.groupCode}`,
        payload,
        refs: {},
        updated_at: now,
        createdAt: now,
        active: true,
        failedAttempts: 0
      });
      group = await groups.findOne({ _id: result.insertedId });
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
      ));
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
      ));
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
        ));
        if (!isAbsent) {
          await upsertSyncDoc(db, 'savings', syncDoc(
            group._id,
            'savings',
            `seed:savings:${week}:${memberIndex + 1}`,
            { amount: 100, date, reversed: false },
            { groupId: `group:${credentials.groupCode}`, meetingId, memberId: memberIds[memberIndex] },
            now
          ));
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
      ));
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
        ));
      }
    }
    await upsertSyncDoc(db, 'fines', syncDoc(
      group._id,
      'fines',
      'seed:fines:1',
      { amount: 20, reason: 'Late loan repayment fine (2 weeks)', date: dateDaysAgo(0, now) },
      { groupId: `group:${credentials.groupCode}`, meetingId: meetingIds[11], memberId: memberIds[6] },
      now
    ));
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
    ));

    for (const account of credentials.users) {
      const loginIdNormalized = account.loginId.toLowerCase();
      await db.collection('users').updateOne(
        { groupId: group._id, role: account.role, loginIdNormalized },
        {
          $setOnInsert: {
            groupId: group._id,
            role: account.role,
            loginId: account.loginId,
            loginIdNormalized,
            passwordHash: await hashSecret(account.password),
            active: true,
            failedAttempts: 0,
            createdAt: now
          }
        },
        { upsert: true }
      );
    }
    const sitaName = memberNames[0][0];
    await db.collection('users').updateOne(
      { groupId: group._id, role: 'member', memberSyncId: memberIds[0] },
      {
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
      },
      { upsert: true }
    );
    console.log(`Seed complete: ${10} members, ${12} meetings, ${attendanceCount.present + attendanceCount.absent} attendance records, ${repaymentNumber} repayments, and ${loans.length} loans.`);
  } finally {
    await closeDatabase();
  }
}

main().catch((error) => {
  console.error('Database seed failed:', error.message);
  process.exitCode = 1;
});
