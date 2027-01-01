import { randomBytes, randomInt } from 'node:crypto';
import { Router } from 'express';
import { ObjectId } from 'mongodb';
import {
  HttpError,
  decryptSecret,
  encryptSecret,
  hashRefreshToken,
  hashSecret,
  requirePassword,
  requirePin,
  requireString,
  verifySecret
} from '../security.js';
import { createSession } from '../auth.js';

const PRIVILEGED_ROLES = new Set(['president', 'treasurer', 'sachiv']);
const ROLE_RANK = { member: 0, sachiv: 1, treasurer: 2, president: 3 };

function roleCanManage(actor, targetRole) {
  return ROLE_RANK[actor] > ROLE_RANK[targetRole] || (actor === 'president' && targetRole !== 'president');
}

function presentGroup(group) {
  return {
    id: 1,
    shgCode: group.shgCode,
    name: group.name,
    village: group.village || '',
    meetingDay: group.meetingDay || 'Thursday',
    weeklySaving: group.weeklySaving ?? 100,
    interestRate: group.interestRate ?? 2,
    lateFine: group.lateFine ?? 10,
    maxLoanMultiple: group.maxLoanMultiple ?? 3
  };
}

function publicUser(user) {
  return {
    id: String(user._id),
    role: user.role,
    loginId: user.loginId ? user.loginId.toUpperCase() : null,
    memberSyncId: user.memberSyncId || null
  };
}

async function makeSessionResponse(db, user, group, jwtSecret, encryptionKey) {
  const session = await createSession(db, user, jwtSecret);
  const financialKey = PRIVILEGED_ROLES.has(user.role) && group.financialKeyEncrypted
    ? decryptSecret(group.financialKeyEncrypted, encryptionKey)
    : null;
  return {
    ...session,
    user: publicUser(user),
    role: user.role,
    memberSyncId: user.memberSyncId || null,
    financialKey,
    group: presentGroup(group)
  };
}

function validateRole(role) {
  if (!['president', 'treasurer', 'sachiv', 'member'].includes(role)) {
    throw new HttpError(400, 'Invalid role.');
  }
  return role;
}

function validateLoginId(value) {
  return requireString(value, 'login ID', { min: 3, max: 80 }).toUpperCase();
}

function asyncRoute(handler) {
  return (req, res, next) => Promise.resolve(handler(req, res, next)).catch(next);
}

export function createAuthRouter({ db, jwtSecret, encryptionKey, authenticate, authTestingMode = false }) {
  const router = Router();

  router.post('/register/group', asyncRoute(async (req, res) => {
    const name = requireString(req.body.name, 'group name', { max: 120 });
    const village = typeof req.body.village === 'string' ? req.body.village.trim().slice(0, 120) : '';
    const pin = requirePin(req.body.groupPin, 'Group PIN');
    const loginId = validateLoginId(req.body.presidentLoginId);
    const password = requirePassword(req.body.presidentPassword);
    const groupCode = String(req.body.groupCode || randomInt(100000, 1000000));
    if (!/^\d{6}$/.test(groupCode)) throw new HttpError(400, 'Group code must contain 6 digits.');

    const group = {
      shgCode: groupCode,
      name,
      village,
      meetingDay: typeof req.body.meetingDay === 'string' ? req.body.meetingDay.slice(0, 32) : 'Thursday',
      weeklySaving: Number(req.body.weeklySaving) || 100,
      interestRate: Number(req.body.interestRate) || 2,
      lateFine: Number(req.body.lateFine) || 10,
      maxLoanMultiple: Number(req.body.maxLoanMultiple) || 3,
      pinHash: await hashSecret(pin),
      financialKeyEncrypted: encryptSecret(randomBytesBase64(32), encryptionKey),
      createdAt: new Date(),
      active: true,
      failedAttempts: 0
    };
    group.sync_id = `group:${groupCode}`;
    group.payload = {
      name,
      village,
      meeting_day: group.meetingDay,
      weekly_saving: group.weeklySaving,
      interest_rate: group.interestRate,
      late_fine: group.lateFine,
      max_loan_multiple: group.maxLoanMultiple,
      created_at: group.createdAt.toISOString()
    };
    group.refs = {};
    group.updated_at = group.createdAt;
    const normalizedLoginId = loginId.toLowerCase();
    const user = {
      groupId: null,
      role: 'president',
      loginId,
      loginIdNormalized: normalizedLoginId,
      passwordHash: await hashSecret(password),
      active: true,
      failedAttempts: 0,
      createdAt: new Date()
    };
    const session = db.client.startSession();
    try {
      await session.withTransaction(async () => {
        const groupResult = await db.collection('groups').insertOne(group, { session });
        user.groupId = groupResult.insertedId;
        const userResult = await db.collection('users').insertOne(user, { session });
        user._id = userResult.insertedId;
      });
    } catch (error) {
      if (error?.code === 11000) throw new HttpError(409, 'Group code or President login ID is already in use.');
      throw error;
    } finally {
      await session.endSession();
    }
    res.status(201).json(await makeSessionResponse(db, user, { ...group, _id: user.groupId }, jwtSecret, encryptionKey));
  }));

  router.post('/login', asyncRoute(async (req, res) => {
    const shgCode = requireString(String(req.body.shgCode || ''), 'SHG code', { min: 6, max: 6 });
    const groupPin = requirePin(req.body.pin, 'Group PIN');
    const role = validateRole(req.body.role);
    const group = await db.collection('groups').findOne({ shgCode, active: true });
    const groupPinValid = group && await verifySecret(group.pinHash, groupPin);
    if (!groupPinValid) throw new HttpError(401, 'Invalid group credentials.');

    let user;
    let credentialValid = false;
    if (role === 'member') {
      const memberName = requireString(req.body.memberName, 'member name', { max: 120 });
      const memberPin = requirePin(req.body.memberPin, 'Member PIN');
      user = await db.collection('users').findOne({
        groupId: group._id,
        role,
        memberNameNormalized: memberName.toLocaleLowerCase(),
        active: true
      });
      if (!authTestingMode && user?.lockedUntil && user.lockedUntil > new Date()) {
        throw new HttpError(429, 'Account temporarily locked. Try again later.');
      }
      credentialValid = user && await verifySecret(user.pinHash, memberPin);
    } else {
      const loginId = validateLoginId(req.body.roleId);
      const password = requirePassword(req.body.rolePassword, 'password');
      user = await db.collection('users').findOne({
        groupId: group._id,
        role,
        loginIdNormalized: loginId.toLowerCase(),
        active: true
      });
      if (!authTestingMode && user?.lockedUntil && user.lockedUntil > new Date()) {
        throw new HttpError(429, 'Account temporarily locked. Try again later.');
      }
      credentialValid = user && await verifySecret(user.passwordHash, password);
    }
    if (!credentialValid) {
      if (user && !authTestingMode) {
        await db.collection('users').updateOne(
          { _id: user._id },
          [{
            $set: {
              failedAttempts: { $add: [{ $ifNull: ['$failedAttempts', 0] }, 1] },
              lockedUntil: {
                $cond: [
                  { $gte: [{ $add: [{ $ifNull: ['$failedAttempts', 0] }, 1] }, 5] },
                  new Date(Date.now() + 15 * 60 * 1000),
                  null
                ]
              }
            }
          }]
        );
      }
      throw new HttpError(401, 'Invalid group credentials.');
    }
    await db.collection('users').updateOne(
      { _id: user._id },
      { $set: { failedAttempts: 0, lockedUntil: null, lastLoginAt: new Date() } }
    );
    res.json(await makeSessionResponse(db, user, group, jwtSecret, encryptionKey));
  }));

  router.post('/refresh', asyncRoute(async (req, res) => {
    const refreshToken = requireString(req.body.refreshToken, 'refresh token', { max: 256 });
    const oldSession = await db.collection('sessions').findOneAndDelete({
      tokenHash: hashRefreshToken(refreshToken),
      expiresAt: { $gt: new Date() }
    });
    if (!oldSession) throw new HttpError(401, 'Refresh session expired. Sign in again.');
    const user = await db.collection('users').findOne({ _id: oldSession.userId, active: true });
    const group = await db.collection('groups').findOne({ _id: oldSession.groupId, active: true });
    if (!user || !group) throw new HttpError(401, 'Session is no longer active.');
    res.json(await makeSessionResponse(db, user, group, jwtSecret, encryptionKey));
  }));

  router.post('/logout', asyncRoute(async (req, res) => {
    const refreshToken = typeof req.body.refreshToken === 'string' ? req.body.refreshToken : '';
    if (refreshToken) {
      await db.collection('sessions').deleteOne({ tokenHash: hashRefreshToken(refreshToken) });
    }
    res.status(204).end();
  }));

  router.put('/group-pin', authenticate, asyncRoute(async (req, res) => {
    if (req.user.role !== 'president') throw new HttpError(403, 'Only the President can change the group PIN.');
    const currentPin = requirePin(req.body.currentPin, 'Current group PIN');
    const newPin = requirePin(req.body.newPin, 'New group PIN');
    if (!await verifySecret(req.group.pinHash, currentPin)) throw new HttpError(401, 'Current group PIN is incorrect.');
    await db.collection('groups').updateOne(
      { _id: req.group._id },
      { $set: { pinHash: await hashSecret(newPin), updatedAt: new Date() } }
    );
    await db.collection('users').updateMany(
      { groupId: req.group._id },
      { $inc: { sessionVersion: 1 } }
    );
    await db.collection('sessions').deleteMany({ groupId: req.group._id });
    res.status(204).end();
  }));

  router.get('/session', authenticate, (req, res) => {
    res.json({ user: publicUser(req.user), group: presentGroup(req.group) });
  });

  router.post('/users', authenticate, asyncRoute(async (req, res) => {
    const role = validateRole(req.body.role);
    if (!roleCanManage(req.user.role, role)) throw new HttpError(403, 'Your role cannot manage this account.');
    let user;
    if (role === 'member') {
      const memberSyncId = requireString(req.body.memberSyncId, 'member ID', { max: 160 });
      const memberName = requireString(req.body.memberName, 'member name', { max: 120 });
      const pin = requirePin(req.body.memberPin, 'Member PIN');
      const member = await db.collection('members').findOne({
        groupId: req.group._id,
        sync_id: memberSyncId,
        _deleted: { $ne: true }
      });
      if (!member || member.payload?.name !== memberName) throw new HttpError(404, 'Member record not found.');
      user = {
        groupId: req.group._id,
        role,
        memberSyncId,
        memberName,
        memberNameNormalized: memberName.toLocaleLowerCase(),
        pinHash: await hashSecret(pin),
        active: true,
        failedAttempts: 0,
        createdAt: new Date()
      };
    } else {
      const loginId = validateLoginId(req.body.loginId);
      const password = requirePassword(req.body.password);
      user = {
        groupId: req.group._id,
        role,
        loginId,
        loginIdNormalized: loginId.toLowerCase(),
        passwordHash: await hashSecret(password),
        active: true,
        failedAttempts: 0,
        createdAt: new Date()
      };
    }
    try {
      const result = await db.collection('users').insertOne(user);
      user._id = result.insertedId;
    } catch (error) {
      if (error?.code === 11000) throw new HttpError(409, 'That login is already in use.');
      throw error;
    }
    res.status(201).json(publicUser(user));
  }));

  router.get('/users', authenticate, asyncRoute(async (req, res) => {
    if (!PRIVILEGED_ROLES.has(req.user.role)) throw new HttpError(403, 'A group officer must manage accounts.');
    const credentials = await db.collection('users')
      .find({ groupId: req.group._id, active: true })
      .project({ role: 1, loginId: 1, memberSyncId: 1, active: 1 })
      .toArray();
    res.json({ credentials: credentials.map(publicUser) });
  }));

  router.put('/members/:syncId/pin', authenticate, asyncRoute(async (req, res) => {
    if (!PRIVILEGED_ROLES.has(req.user.role)) throw new HttpError(403, 'A group officer must set this PIN.');
    const memberSyncId = requireString(req.params.syncId, 'member ID', { max: 160 });
    const pin = requirePin(req.body.memberPin, 'Member PIN');
    const memberRecord = await db.collection('members').findOne({
      groupId: req.group._id,
      sync_id: memberSyncId,
      _deleted: { $ne: true }
    });
    if (!memberRecord) throw new HttpError(404, 'Member record not found.');
    const memberName = String(memberRecord.payload?.name || '').trim();
    if (!memberName) throw new HttpError(409, 'Member record has no registered name.');
    await db.collection('users').updateOne(
      { groupId: req.group._id, role: 'member', memberSyncId },
      { $set: {
        memberName,
        memberNameNormalized: memberName.toLocaleLowerCase(),
        pinHash: await hashSecret(pin),
        active: true,
        failedAttempts: 0,
        lockedUntil: null,
        updatedAt: new Date()
      }, $setOnInsert: { groupId: req.group._id, role: 'member', memberSyncId, createdAt: new Date() } },
      { upsert: true }
    );
    res.status(204).end();
  }));

  router.put('/credentials', authenticate, asyncRoute(async (req, res) => {
    const credentialField = req.user.role === 'member' ? 'pinHash' : 'passwordHash';
    const oldValue = req.user.role === 'member'
      ? requirePin(req.body.currentCredential, 'Current PIN')
      : requirePassword(req.body.currentCredential, 'Current password');
    const newValue = req.user.role === 'member'
      ? requirePin(req.body.newCredential, 'New PIN')
      : requirePassword(req.body.newCredential, 'New password');
    if (!await verifySecret(req.user[credentialField], oldValue)) {
      throw new HttpError(401, 'Current credential is incorrect.');
    }
    const nextHash = await hashSecret(newValue);
    await db.collection('users').updateOne(
      { _id: req.user._id },
      {
        $set: { [credentialField]: nextHash, failedAttempts: 0, lockedUntil: null, updatedAt: new Date() },
        $inc: { sessionVersion: 1 }
      }
    );
    await db.collection('sessions').deleteMany({ userId: req.user._id });
    res.status(204).end();
  }));

  router.put('/users/:userId/credentials', authenticate, asyncRoute(async (req, res) => {
    if (!ObjectId.isValid(req.params.userId)) throw new HttpError(400, 'Invalid user ID.');
    const target = await db.collection('users').findOne({
      _id: new ObjectId(req.params.userId),
      groupId: req.group._id,
      active: true
    });
    if (!target || !roleCanManage(req.user.role, target.role)) throw new HttpError(404, 'Account not found.');
    const field = target.role === 'member' ? 'pinHash' : 'passwordHash';
    const nextValue = target.role === 'member'
      ? requirePin(req.body.newCredential, 'New PIN')
      : requirePassword(req.body.newCredential, 'New password');
    await db.collection('users').updateOne(
      { _id: target._id },
      {
        $set: { [field]: await hashSecret(nextValue), failedAttempts: 0, lockedUntil: null, updatedAt: new Date() },
        $inc: { sessionVersion: 1 }
      }
    );
    await db.collection('sessions').deleteMany({ userId: target._id });
    res.status(204).end();
  }));

  return router;
}

function randomBytesBase64(length) {
  return randomBytes(length).toString('base64');
}
