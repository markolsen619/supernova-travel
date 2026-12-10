// scripts/backfill-leg-modes.mjs
// Usage: (cd functions && npm run build) && node scripts/backfill-leg-modes.mjs [--dry-run] [--trip ID]
import { createRequire } from 'node:module';
import os from 'node:os';
const require = createRequire(import.meta.url);
const admin = require('../functions/node_modules/firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(`${os.homedir()}/.config/supernova/service-account.json`)) });
const { tripCities, cityNights, legModes, sameModes, legBookings } = require('../functions/lib/legModes.js');
const { tripStartDay } = require('../functions/lib/bookingStops.js');

const db = admin.firestore();
const dry = process.argv.includes('--dry-run');
const only = process.argv.includes('--trip') ? process.argv[process.argv.indexOf('--trip') + 1] : null;

const trips = only ? [await db.doc(`trips/${only}`).get()] : (await db.collection('trips').get()).docs;
let written = 0;
for (const t of trips) {
  const trip = t.data();
  if (!trip) continue;
  const cities = tripCities(trip);
  if (cities.length < 2) continue;
  const members = new Set([trip.authorUid, ...(trip.collaborators ?? [])].filter(Boolean));
  const linked = [];
  for (const [kind, col] of [['boarding_pass', 'boarding_passes'], ['reservation', 'reservations']]) {
    (await db.collection(col).where('tripId', '==', t.id).get()).docs.forEach((d) => linked.push({ kind, data: d.data() }));
  }
  const bookings = legBookings(linked, t.id, members);
  const dayCities = (await db.collection(`trips/${t.id}/days`).orderBy('dayNumber').get()).docs.map((d) => d.get('destinationIndex') ?? 0);
  const modes = legModes(cities, cityNights(cities, dayCities), tripStartDay(trip), bookings);
  const ref = db.doc(`trips/${t.id}/travel/legModes`);
  const cur = (await ref.get()).data();
  if (sameModes(cur?.modes, modes)) continue;
  console.log(t.id, trip.title, JSON.stringify(modes));
  if (!dry) await ref.set({ modes, updatedAtMs: Date.now() });
  written++;
}
console.log(dry ? `[dry run] ${written} would be written` : `${written} written`);
process.exit(0);
