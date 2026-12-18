// scripts/backfill-funnel.mjs — fills signedUpAt and the first trip for accounts that existed before the funnel
// (spec 2026-12-17). Other steps stay unknown. Safe to re-run: funnelPatch never overwrites a value.
// Usage: (cd functions && npm run build) && node scripts/backfill-funnel.mjs [--dry-run]
import { createRequire } from 'node:module';
import os from 'node:os';
const require = createRequire(import.meta.url);
const admin = require('../functions/node_modules/firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(`${os.homedir()}/.config/supernova/service-account.json`)) });
const { funnelPatch, firstTripKind } = require('../functions/lib/funnel.js');

const db = admin.firestore();
const dry = process.argv.includes('--dry-run');
const ms = (v) => (v && typeof v.toMillis === 'function' ? v.toMillis() : typeof v === 'number' ? v : null);

const users = (await db.collection('users').get()).docs;
let written = 0; let withTrip = 0;
for (const u of users) {
  const fields = {};
  const signedUp = ms(u.get('createdAt'));
  if (signedUp !== null) fields.signedUpAt = signedUp;
  const trips = (await db.collection('trips').where('authorUid', '==', u.id).get()).docs
    .map((t) => ({ data: t.data(), at: ms(t.get('createdAt')) }))
    .filter((t) => t.at !== null && t.data.isEditorial !== true)
    .sort((a, b) => a.at - b.at);
  if (trips.length) { fields.firstTripAt = trips[0].at; fields.firstTripKind = firstTripKind(trips[0].data); withTrip++; }
  if (!Object.keys(fields).length) continue;
  const ref = db.doc(`funnel/${u.id}`);
  if (dry) {
    if (funnelPatch((await ref.get()).data(), fields)) written++;
    continue;
  }
  await db.runTransaction(async (tx) => {
    const patch = funnelPatch((await tx.get(ref)).data(), fields);
    if (patch) { tx.set(ref, patch, { merge: true }); written++; }
  });
}
console.log(`${users.length} accounts; ${withTrip} with a first trip; ${written} funnel records ${dry ? 'would change' : 'changed'}.`);
