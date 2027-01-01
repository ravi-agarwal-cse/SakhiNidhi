import { ObjectId } from 'mongodb';
import {
  HttpError,
  hashRefreshToken,
  issueAccessToken,
  newRefreshToken,
  refreshExpiry,
  verifyAccessToken
} from './security.js';

export function createAuthMiddleware({ db, jwtSecret }) {
  return async function authenticate(req, _res, next) {
    try {
      const authorization = req.get('authorization') || '';
      const token = authorization.startsWith('Bearer ') ? authorization.slice(7) : null;
      const claims = verifyAccessToken(token, jwtSecret);
      if (!ObjectId.isValid(claims.sub) || !ObjectId.isValid(claims.groupId)) {
        throw new HttpError(401, 'Authentication required.');
      }
      const [user, group] = await Promise.all([
        db.collection('users').findOne({ _id: new ObjectId(claims.sub), active: true }),
        db.collection('groups').findOne({ _id: new ObjectId(claims.groupId), active: true })
      ]);
      if (!user || !group || !user.groupId.equals(group._id)) {
        throw new HttpError(401, 'Session is no longer active.');
      }
      if ((Number(claims.ver) || 0) !== (Number(user.sessionVersion) || 0)) {
        throw new HttpError(401, 'Session is no longer active.');
      }
      req.user = user;
      req.group = group;
      req.claims = claims;
      next();
    } catch (error) {
      next(error);
    }
  };
}

export async function createSession(db, user, jwtSecret) {
  const refreshToken = newRefreshToken();
  const expiresAt = refreshExpiry();
  await db.collection('sessions').insertOne({
    userId: user._id,
    groupId: user.groupId,
    tokenHash: hashRefreshToken(refreshToken),
    createdAt: new Date(),
    expiresAt
  });
  return {
    accessToken: issueAccessToken(user, jwtSecret),
    refreshToken,
    expiresAt
  };
}
