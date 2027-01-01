import { MongoClient } from 'mongodb';

let client;
let database;

export async function connectDatabase(uri, databaseName) {
  if (!uri) throw new Error('MONGODB_URI is required.');
  client = new MongoClient(uri, { appName: 'SakhiNidhi-API' });
  await client.connect();
  database = client.db(databaseName || undefined);
  await Promise.all([
    database.collection('groups').createIndex({ shgCode: 1 }, { unique: true }),
    database.collection('users').createIndex(
      { groupId: 1, role: 1, loginIdNormalized: 1 },
      { unique: true, partialFilterExpression: { loginIdNormalized: { $type: 'string' } } }
    ),
    database.collection('users').createIndex(
      { groupId: 1, role: 1, memberNameNormalized: 1 },
      { unique: true, partialFilterExpression: { memberNameNormalized: { $type: 'string' } } }
    ),
    database.collection('sessions').createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ...['members', 'meetings', 'attendance', 'savings', 'loans', 'repayments', 'fines', 'auditLogs']
      .map((name) => database.collection(name).createIndex({ groupId: 1, sync_id: 1 }, { unique: true })),
    ...['members', 'meetings', 'attendance', 'savings', 'loans', 'repayments', 'fines', 'auditLogs']
      .map((name) => database.collection(name).createIndex({ groupId: 1, updated_at: 1 }))
  ]);
  return database;
}

export function getDatabase() {
  if (!database) throw new Error('MongoDB is not connected.');
  return database;
}

export async function closeDatabase() {
  if (client) await client.close();
  client = null;
  database = null;
}
