import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { ObjectId } from 'mongodb';
import { createAuthMiddleware } from './auth.js';
import { createAuthRouter } from './routes/auth.js';
import { createSyncRouter } from './routes/sync.js';
import { HttpError, verifyAccessToken } from './security.js';

export function createApp({ db, jwtSecret, encryptionKey, corsOrigins, io, authTestingMode = false }) {
  const app = express();
  const authenticate = createAuthMiddleware({ db, jwtSecret });
  const originSet = new Set(corsOrigins);

  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({
    origin(origin, callback) {
      if (!origin || originSet.has(origin)) return callback(null, true);
      callback(new HttpError(403, 'Origin is not allowed.'));
    },
    methods: ['GET', 'POST', 'PUT', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization']
  }));
  app.use(express.json({ limit: '8mb' }));
  app.get('/health', (_req, res) => res.json({ status: 'ok' }));
  if (!authTestingMode) {
    const loginLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 300,
      skipSuccessfulRequests: true,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many unsuccessful sign-in attempts. Try again later.' }
    });
    const registrationLimiter = rateLimit({
      windowMs: 15 * 60 * 1000,
      limit: 10,
      standardHeaders: 'draft-7',
      legacyHeaders: false,
      message: { error: 'Too many registration attempts. Try again later.' }
    });
    app.use('/api/auth/login', loginLimiter);
    app.use('/api/auth/register', registrationLimiter);
  }
  app.use('/api/auth', createAuthRouter({ db, jwtSecret, encryptionKey, authenticate, authTestingMode }));
  app.use('/api/sync', createSyncRouter({ db, authenticate, io, encryptionKey }));

  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth?.token;
      const claims = verifyAccessToken(token, jwtSecret);
      if (!ObjectId.isValid(claims.sub) || !ObjectId.isValid(claims.groupId)) {
        return next(new Error('Unauthorized'));
      }
      const user = await db.collection('users').findOne({
        _id: new ObjectId(claims.sub),
        groupId: new ObjectId(claims.groupId),
        active: true
      });
      if (!user || (Number(claims.ver) || 0) !== (Number(user.sessionVersion) || 0)) {
        return next(new Error('Unauthorized'));
      }
      socket.data.groupId = String(user.groupId);
      next();
    } catch {
      next(new Error('Unauthorized'));
    }
  });
  io.on('connection', (socket) => {
    socket.join(socket.data.groupId);
  });

  app.use((req, _res, next) => next(new HttpError(404, 'Route not found.')));
  app.use((error, _req, res, _next) => {
    const status = Number.isInteger(error.status) ? error.status : 500;
    if (status >= 500) console.error('API request failed.', error.message);
    res.status(status).json({ error: status >= 500 ? 'Internal server error.' : error.message });
  });
  return app;
}
