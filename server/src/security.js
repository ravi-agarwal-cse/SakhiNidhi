import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  createHash,
  randomBytes,
  timingSafeEqual
} from 'node:crypto';
import argon2 from 'argon2';

const ACCESS_TOKEN_TTL_SECONDS = 15 * 60;
const REFRESH_TOKEN_TTL_MS = 30 * 24 * 60 * 60 * 1000;

export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function requireString(value, name, { min = 1, max = 256 } = {}) {
  if (typeof value !== 'string' || value.trim().length < min || value.length > max) {
    throw new HttpError(400, `Invalid ${name}.`);
  }
  return value.trim();
}

export function requirePin(value, name = 'PIN') {
  if (typeof value !== 'string' || !/^\d{6,12}$/.test(value)) {
    throw new HttpError(400, `${name} must contain 6-12 digits.`);
  }
  return value;
}

export function requirePassword(value, name = 'password') {
  if (typeof value !== 'string' || value.length < 12 || value.length > 256) {
    throw new HttpError(400, `${name} must contain at least 12 characters.`);
  }
  return value;
}

export function hashSecret(value) {
  return argon2.hash(value, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1
  });
}

export function verifySecret(hash, value) {
  return typeof hash === 'string' && typeof value === 'string'
    ? argon2.verify(hash, value)
    : Promise.resolve(false);
}

export function hashRefreshToken(token) {
  return createHash('sha256').update(token).digest('hex');
}

export function newRefreshToken() {
  return randomBytes(48).toString('base64url');
}

function base64url(value) {
  return Buffer.from(value).toString('base64url');
}

export function issueAccessToken(user, secret, now = Date.now()) {
  const issuedAt = Math.floor(now / 1000);
  const header = base64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64url(JSON.stringify({
    sub: String(user._id),
    groupId: String(user.groupId),
    role: user.role,
    memberSyncId: user.memberSyncId || null,
    ver: Number(user.sessionVersion) || 0,
    iat: issuedAt,
    exp: issuedAt + ACCESS_TOKEN_TTL_SECONDS,
    iss: 'sakhinidhi-api',
    aud: 'sakhinidhi-client'
  }));
  const content = `${header}.${payload}`;
  const signature = createHmac('sha256', secret).update(content).digest('base64url');
  return `${content}.${signature}`;
}

export function verifyAccessToken(token, secret, now = Date.now()) {
  if (typeof token !== 'string') throw new HttpError(401, 'Authentication required.');
  const parts = token.split('.');
  if (parts.length !== 3) throw new HttpError(401, 'Authentication required.');
  const content = `${parts[0]}.${parts[1]}`;
  const expected = createHmac('sha256', secret).update(content).digest();
  let actual;
  try {
    actual = Buffer.from(parts[2], 'base64url');
  } catch {
    throw new HttpError(401, 'Authentication required.');
  }
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    throw new HttpError(401, 'Authentication required.');
  }
  let claims;
  try {
    claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  } catch {
    throw new HttpError(401, 'Authentication required.');
  }
  if (
    claims.iss !== 'sakhinidhi-api' ||
    claims.aud !== 'sakhinidhi-client' ||
    !Number.isFinite(claims.exp) ||
    claims.exp <= Math.floor(now / 1000)
  ) {
    throw new HttpError(401, 'Session expired.');
  }
  return claims;
}

export function encryptSecret(value, keyHex) {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters.');
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return {
    iv: iv.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    tag: cipher.getAuthTag().toString('base64')
  };
}

export function decryptSecret(encrypted, keyHex) {
  const key = Buffer.from(keyHex, 'hex');
  if (key.length !== 32) throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hex characters.');
  const instance = createDecipheriv('aes-256-gcm', key, Buffer.from(encrypted.iv, 'base64'));
  instance.setAuthTag(Buffer.from(encrypted.tag, 'base64'));
  return Buffer.concat([
    instance.update(Buffer.from(encrypted.ciphertext, 'base64')),
    instance.final()
  ]).toString('utf8');
}

export function refreshExpiry() {
  return new Date(Date.now() + REFRESH_TOKEN_TTL_MS);
}
