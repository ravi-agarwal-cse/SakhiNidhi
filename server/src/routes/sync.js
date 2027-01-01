import { Router } from 'express';
import { HttpError, requireString } from '../security.js';
import { encryptMemberFinancialPayload } from '../memberPayload.js';

const COLLECTIONS = {
  groups: 'groups',
  members: 'members',
  meetings: 'meetings',
  attendance: 'attendance',
  savings: 'savings',
  loans: 'loans',
  repayments: 'repayments',
  fines: 'fines',
  audit_log: 'auditLogs'
};
const REFERENCES = {
  members: { groupId: 'groups' },
  meetings: { groupId: 'groups' },
  attendance: { meetingId: 'meetings', memberId: 'members' },
  savings: { groupId: 'groups', meetingId: 'meetings', memberId: 'members' },
  loans: { groupId: 'groups', memberId: 'members' },
  repayments: { groupId: 'groups', loanId: 'loans', memberId: 'members', meetingId: 'meetings' },
  fines: { groupId: 'groups', meetingId: 'meetings', memberId: 'members' },
  audit_log: { groupId: 'groups' }
};
const PRIVILEGED_ROLES = new Set(['president', 'treasurer', 'sachiv']);
const MEMBER_FIELDS = new Set([
  'aadhaar_number', 'pan_number', 'has_no_pan', 'ckyc_number', 'ckyc_status',
  'photo_doc', 'aadhaar_doc', 'pan_doc', 'signature_doc', 'bank_passbook_doc'
]);
const FINANCIAL_FIELDS = [
  'aadhaar_number', 'pan_number', 'account_number', 'ckyc_number', 'bank_name',
  'ifsc_code', 'photo_doc', 'aadhaar_doc', 'pan_doc', 'signature_doc',
  'bank_passbook_doc'
];
const FINANCIAL_HASH_FIELDS = ['aadhaar_number', 'pan_number', 'account_number', 'ckyc_number'];

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

function memberCanRead(record, user) {
  return record.table_name === 'groups' ||
    record.table_name === 'meetings' ||
    (record.table_name === 'members' && record.sync_id === user.memberSyncId) ||
    ['attendance', 'savings', 'loans', 'repayments', 'fines'].includes(record.table_name) &&
      record.refs?.memberId === user.memberSyncId;
}

async function validateReferences(db, group, tableName, refs) {
  const relations = REFERENCES[tableName] || {};
  for (const [field, targetTable] of Object.entries(relations)) {
    const reference = refs?.[field];
    if (field === 'groupId') {
      if (reference !== `group:${group.shgCode}`) throw new HttpError(400, 'Record group reference is invalid.');
      continue;
    }
    if (reference == null) continue;
    const target = await db.collection(COLLECTIONS[targetTable]).findOne({
      groupId: group._id,
      sync_id: reference,
      _deleted: { $ne: true }
    });
    if (!target) throw new HttpError(409, `Cannot sync ${tableName} before its ${targetTable} reference.`);
  }
}

function validateRecord(record) {
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new HttpError(400, 'Invalid sync record.');
  const tableName = requireString(record.tableName, 'table name', { max: 32 });
  if (!Object.hasOwn(COLLECTIONS, tableName)) throw new HttpError(400, 'Unsupported sync table.');
  const syncId = requireString(record.syncId, 'sync ID', { max: 200 });
  if (!record.payload || typeof record.payload !== 'object' || Array.isArray(record.payload)) {
    throw new HttpError(400, 'Invalid sync payload.');
  }
  if (!record.refs || typeof record.refs !== 'object' || Array.isArray(record.refs)) {
    throw new HttpError(400, 'Invalid sync references.');
  }
  return { tableName, syncId, payload: record.payload, refs: record.refs };
}

function validateFinancialPayload(payload) {
  for (const field of FINANCIAL_FIELDS) {
    const value = payload[field];
    if (value !== undefined && value !== null && value !== '' &&
      (typeof value !== 'string' || !value.startsWith('enc:v1:'))) {
      throw new HttpError(400, `Financial field "${field}" must be encrypted before sync.`);
    }
  }
  for (const field of FINANCIAL_HASH_FIELDS) {
    const value = payload[`${field}_hash`];
    if (value !== undefined && value !== null &&
      (typeof value !== 'string' || !/^sha256:[a-f0-9]{64}$/i.test(value))) {
      throw new HttpError(400, `Financial hash "${field}" is invalid.`);
    }
  }
}

export function createSyncRouter({ db, authenticate, io, encryptionKey }) {
  const router = Router();

  router.post('/push', authenticate, asyncRoute(async (req, res) => {
    if (!Array.isArray(req.body.records) || req.body.records.length > 100) {
      throw new HttpError(400, 'Sync batch must contain at most 100 records.');
    }
    const accepted = [];
    for (const input of req.body.records) {
      const record = validateRecord(input);
      if (record.tableName === 'groups') {
        if (!PRIVILEGED_ROLES.has(req.user.role) || record.syncId !== `group:${req.group.shgCode}`) {
          throw new HttpError(403, 'You cannot update this group record.');
        }
        const next = {
          ...req.group.payload,
          ...record.payload
        };
        const allowed = [
          'name', 'village', 'meeting_day', 'weekly_saving', 'interest_rate',
          'late_fine', 'max_loan_multiple', 'created_at'
        ];
        const payload = Object.fromEntries(allowed.filter((key) => key in next).map((key) => [key, next[key]]));
        const updatedAt = new Date();
        const groupFields = {
          name: payload.name,
          village: payload.village,
          meetingDay: payload.meeting_day,
          weeklySaving: Number(payload.weekly_saving) || 100,
          interestRate: Number(payload.interest_rate) || 2,
          lateFine: Number(payload.late_fine) || 10,
          maxLoanMultiple: Number(payload.max_loan_multiple) || 3
        };
        await db.collection('groups').updateOne(
          { _id: req.group._id },
          { $set: { ...groupFields, payload, updated_at: updatedAt, sync_id: record.syncId, refs: {} } }
        );
        accepted.push({ tableName: record.tableName, syncId: record.syncId, updatedAt });
        continue;
      }
      if (req.user.role === 'member') {
        if (
          !['members', 'attendance', 'savings', 'loans', 'repayments', 'fines'].includes(record.tableName) ||
          record.refs.memberId !== req.user.memberSyncId ||
          (record.tableName === 'members' && record.syncId !== req.user.memberSyncId)
        ) {
          throw new HttpError(403, 'Members can only sync their own records.');
        }
        if (record.tableName === 'members') {
          const existing = await db.collection('members').findOne({
            groupId: req.group._id,
            sync_id: record.syncId,
            _deleted: { $ne: true }
          });
          if (!existing) throw new HttpError(409, 'Sync the member record before uploading member changes.');
          record.payload = {
            ...existing.payload,
            ...Object.fromEntries(
              Object.entries(record.payload).filter(([key]) => MEMBER_FIELDS.has(key))
            )
          };
          record.payload.is_sachiv_verified = false;
          if (record.payload.ckyc_status === 'verified') record.payload.ckyc_status = 'pending';
          delete record.payload.verified_by;
          delete record.payload.verified_at;
          record.payload = encryptMemberFinancialPayload(record.payload, req.group, encryptionKey);
        }
      } else if (!PRIVILEGED_ROLES.has(req.user.role)) {
        throw new HttpError(403, 'Role is not authorized to sync records.');
      }
      if (record.tableName === 'members') validateFinancialPayload(record.payload);
      await validateReferences(db, req.group, record.tableName, record.refs);
      const updatedAt = new Date();
      await db.collection(COLLECTIONS[record.tableName]).updateOne(
        { groupId: req.group._id, sync_id: record.syncId },
        {
          $set: {
            groupId: req.group._id,
            table_name: record.tableName,
            sync_id: record.syncId,
            payload: record.payload,
            refs: record.refs,
            updated_at: updatedAt,
            _deleted: Boolean(record.payload._deleted)
          }
        },
        { upsert: true }
      );
      accepted.push({ tableName: record.tableName, syncId: record.syncId, updatedAt });
    }
    if (accepted.length) io.to(String(req.group._id)).emit('sync:changed');
    res.json({ records: accepted, serverTime: new Date().toISOString() });
  }));

  router.get('/pull', authenticate, asyncRoute(async (req, res) => {
    const cursorText = typeof req.query.cursor === 'string' ? req.query.cursor : '';
    const cursor = cursorText ? new Date(cursorText) : null;
    if (cursor && Number.isNaN(cursor.getTime())) throw new HttpError(400, 'Invalid sync cursor.');
    const syncStartedAt = new Date();
    const query = { groupId: req.group._id };
    query.updated_at = {
      ...(cursor ? { $gte: cursor } : {}),
      $lte: syncStartedAt
    };
    const tableNames = Object.keys(COLLECTIONS).filter((tableName) => tableName !== 'groups');
    const resultSets = await Promise.all([
      db.collection('groups').findOne({ _id: req.group._id }),
      ...tableNames.map((tableName) =>
        db.collection(COLLECTIONS[tableName])
          .find(query)
          .sort({ updated_at: 1 })
          .limit(5000)
          .toArray()
          .then((records) => records.map((record) => ({ ...record, table_name: tableName })))
      )
    ]);
    const records = [];
    const groupRecord = resultSets[0];
    if (
      groupRecord?.sync_id &&
      groupRecord.updated_at <= syncStartedAt &&
      (!cursor || groupRecord.updated_at >= cursor)
    ) {
      records.push({
        table_name: 'groups',
        sync_id: groupRecord.sync_id,
        payload: groupRecord.payload,
        refs: {},
        updated_at: groupRecord.updated_at.toISOString()
      });
    }
    for (const rows of resultSets.slice(1)) {
      for (const record of rows) {
        const wireRecord = {
          table_name: record.table_name,
          sync_id: record.sync_id,
          payload: record._deleted ? { _deleted: true } : record.payload,
          refs: record.refs || {},
          updated_at: record.updated_at.toISOString()
        };
        if (req.user.role === 'member' && !memberCanRead(wireRecord, req.user)) continue;
        records.push(wireRecord);
      }
    }
    records.sort((left, right) => left.updated_at.localeCompare(right.updated_at));
    res.json({ records, serverTime: syncStartedAt.toISOString() });
  }));

  router.get('/roster', authenticate, asyncRoute(async (req, res) => {
    const members = await db.collection('members')
      .find({ groupId: req.group._id, _deleted: { $ne: true }, 'payload.active': { $ne: false } })
      .project({ sync_id: 1, payload: 1, updated_at: 1 })
      .sort({ 'payload.name': 1 })
      .toArray();
    res.json({
      members: members.map((member) => ({
        sync_id: member.sync_id,
        name: member.payload?.name || '',
        role: member.payload?.role || 'सदस्य',
        active: member.payload?.active !== false,
        updated_at: member.updated_at?.toISOString() || null
      }))
    });
  }));

  return router;
}
