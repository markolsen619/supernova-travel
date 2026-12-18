// scripts/crash-user.mjs — the coded id Sentry shows for an account (spec 2026-12-17). Read-only.
// Usage: node scripts/crash-user.mjs <username | uid:UID>
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import os from 'node:os';
const require = createRequire(import.meta.url);
const admin = require('../functions/node_modules/firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(`${os.homedir()}/.config/supernova/service-account.json`)) });

const arg = process.argv[2];
if (!arg) { console.error('Usage: node scripts/crash-user.mjs <username | uid:UID>'); process.exit(1); }
let uid = arg.startsWith('uid:') ? arg.slice(4) : null;
if (!uid) {
  const hits = (await admin.firestore().collection('users').where('username', '==', arg).get()).docs;
  if (hits.length !== 1) { console.error(`Expected one account named "${arg}", found ${hits.length}.`); process.exit(1); }
  uid = hits[0].id;
}
const id = createHash('sha256').update(`supernova:${uid}`).digest('hex').slice(0, 16);
console.log(`${id}\nSearch Sentry for user.id:${id}`);
