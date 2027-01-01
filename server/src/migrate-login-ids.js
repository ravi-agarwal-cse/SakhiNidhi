import './env.js';
import { closeDatabase, connectDatabase } from './db.js';

async function main() {
  const groupCode = process.env.MIGRATE_GROUP_CODE || '';
  if (!/^\d{6}$/.test(groupCode)) {
    throw new Error("MIGRATE_GROUP_CODE must contain the target group's six-digit code.");
  }
  if (!process.env.MONGODB_DATABASE) {
    throw new Error('MONGODB_DATABASE is required to avoid migrating an unintended database.');
  }

  const db = await connectDatabase(process.env.MONGODB_URI, process.env.MONGODB_DATABASE);
  try {
    const group = await db.collection('groups').findOne({ shgCode: groupCode });
    if (!group) throw new Error(`Group ${groupCode} was not found; no login IDs were changed.`);

    const users = db.collection('users');
    const accounts = await users.find({
      groupId: group._id,
      loginId: { $type: 'string' }
    }).project({ loginId: 1 }).toArray();
    const changes = accounts.filter(({ loginId }) => loginId !== loginId.toUpperCase());
    if (changes.length) {
      await users.bulkWrite(changes.map(({ _id, loginId }) => ({
        updateOne: {
          filter: { _id, groupId: group._id, loginId },
          update: { $set: { loginId: loginId.toUpperCase() } }
        }
      })));
    }

    console.log(`Uppercased ${changes.length} login ID(s) in database "${process.env.MONGODB_DATABASE}" for group ${groupCode}.`);
    console.log('Passwords, PINs, sessions, and normalized login keys were not changed.');
  } finally {
    await closeDatabase();
  }
}

main().catch((error) => {
  console.error('Login ID migration failed:', error.message);
  process.exitCode = 1;
});
