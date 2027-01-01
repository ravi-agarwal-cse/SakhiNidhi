import './env.js';
import { createServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { connectDatabase, closeDatabase } from './db.js';
import { createApp } from './app.js';

const { MONGODB_URI, JWT_SECRET, DATA_ENCRYPTION_KEY } = process.env;
if (!MONGODB_URI) throw new Error('MONGODB_URI is required.');
if (!JWT_SECRET || Buffer.byteLength(JWT_SECRET) < 32) {
  throw new Error('JWT_SECRET must contain at least 32 bytes.');
}
if (!/^[a-fA-F0-9]{64}$/.test(DATA_ENCRYPTION_KEY || '')) {
  throw new Error('DATA_ENCRYPTION_KEY must be 32 bytes encoded as 64 hexadecimal characters.');
}

const db = await connectDatabase(MONGODB_URI, process.env.MONGODB_DATABASE);
const httpServer = createServer();
const corsOrigins = (process.env.CORS_ORIGINS || 'http://localhost:5173,http://localhost:8081')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);
const io = new SocketServer(httpServer, {
  cors: { origin: corsOrigins, methods: ['GET', 'POST'] }
});
const authTestingMode = process.env.AUTH_TESTING_MODE === 'true'
  && ['development', 'test'].includes(process.env.NODE_ENV);
const app = createApp({
  db,
  jwtSecret: JWT_SECRET,
  encryptionKey: DATA_ENCRYPTION_KEY,
  corsOrigins,
  io,
  authTestingMode
});
httpServer.on('request', app);
const port = Number(process.env.PORT) || 3000;
httpServer.listen(port, () => console.log(`SakhiNidhi API listening on port ${port}.`));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, async () => {
    await new Promise((resolve) => httpServer.close(resolve));
    await io.close();
    await closeDatabase();
    process.exit(0);
  });
}
