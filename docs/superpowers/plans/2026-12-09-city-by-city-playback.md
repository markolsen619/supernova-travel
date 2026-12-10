# City-by-City Playback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Multi-city trips play back city by city: zoom into each city, show a 4–5 photo slideshow, then follow the real travel mode (plane / train / bus / ferry / car) to the next city. Single-city trips keep the flyover director.

**Architecture:**
- **Server:**
  - A pure `functions/src/legModes.ts` decides each leg's mode from the members' linked bookings.
  - `legModeFunctions.ts` writes only the modes to `trips/{id}/travel/legModes`.
  - It's called from the existing booking-write hook and from a new trip trigger.
- **App:**
  - A pure `utils/cityPlayback.ts` plans the whole playback as timed phases (opening, arrive, photo×n / circle, leg, end) and computes each phase's camera.
  - A pure clock reducer (`utils/cityClock.ts`) runs the plan.
  - `TripMapView` picks city mode when the trip has ≥ 2 cities, draws the legs by mode with a moving icon, and shows prints and cards. Films use the same plan on film timings.

**Tech Stack:** Expo SDK 54 / React Native, `@rnmapbox/maps`, TanStack Query, Firebase Functions v2 + Admin SDK, Jest (pure-function tests only).

**Spec:** `docs/superpowers/specs/2026-12-09-city-by-city-playback-design.md`

## Global Constraints

**When city mode applies:**
- City mode applies to trips with **≥ 2 cities** (destination + `additionalDestinations`); 1 city keeps the flyover director unchanged.
- It is used by both playback and the recorded trip video.

**Timings:**

| Phase | Playback | Film |
|---|---|---|
| Opening | 3000 ms | 3000 ms |
| Arrive | 3000 ms | 2000 ms |
| Photo | 2500 ms each, up to 5 | 2000 ms each, up to 3 |
| Circle (city with no photos) | 4000 ms | 4000 ms |
| Leg | 4000 ms ≤ 200 km → 6000 ms ≥ 800 km, linear between | 3000 ms |
| End | 2000 ms | 2000 ms |

- With **> 12 cities**, playback also uses 3 photos a city.

**Copy (sentence case except eyebrows/cards, which are uppercase):**
- Opening eyebrow: `"{N} CITIES · {M} COUNTRIES · {D} DAYS"`; drop `" · {M} COUNTRIES"` when M = 1.
- Arrive card: `"{CITY} · {COUNTRY} · {n} NIGHT(S)"`; the last city: `"{CITY} · {COUNTRY}"`.
- Circle card: `"{City} · {n} nights · {k} places"`.
- Leg card: `"By {train|plane|bus|ferry|car} to {City} · {km} km"`, with km = straight-line distance rounded to 10.

**Photos:**
- Viewer-visible only: members' review photos plus journal photos (`useStopPhotos`).
- Order: highest rating first, unrated last, then earlier day, then stop order.
- At most one per place on the first pass, round-robin across the city's days; second pass only if short.

**Leg modes:**
- Stored at `trips/{tripId}/travel/legModes` = `{ modes: (mode|null)[], updatedAtMs }`, with length = cities − 1.
- Only the modes are stored: no times, codes, seats, stations or owners.
- Rules: readable by whoever can read the trip; **no client writes**.
- Not on the trip doc; written only when `modes` changes; deleted with the trip.
- Mode values: `'plane' | 'train' | 'bus' | 'ferry'`; `null` = car.
- Priority when several match: the one matching the city wins, then plane > train > ferry > bus.
- Airport match within 100 km. Booking must depart on the arrival day of city i+1 and be linked to the trip (`tripId`).

**App rules (CLAUDE.md, repeated here):**
- No emoji; Phosphor icons only.
- `useTheme()` colours, except in `TripMapView` (always-dark, allowed).
- `StyleSheet.create` module-level; theme colours inline.
- `useCallback` for handlers passed to children.
- `@/` imports.
- No `onSnapshot`.
- Haptics: Light on nav/select.
- Touch targets ≥ 44 pt and `accessibilityLabel` on icon buttons.

**Server rules:**
- Deploy only changed functions.
- Never print secrets.
- Server deploys, the backfill run, OTA/store releases and merges only on the owner's explicit OK.

## Review Focus

1. **A booking linked to the trip but departing the day before arrival** (overnight train / red-eye) must not be matched. Legs stay car, the playback still works. Pinned in Task 1 (`wrong day` test).
2. **Same city visited twice** (Prague → Vienna → Prague) gives two separate city steps, each with photos only from its own days. Pinned in Task 3 (`cityPhotos same city twice`).
3. **A photo URL that never loads** (offline, deleted file) must not stall or freeze the clock. Prints are optional per phase and the clock never waits for them. Pinned in Task 4 (`clock ignores media`): the reducer has no media input.
4. **Pausing mid-leg and resuming** keeps the camera and the icon at the same point, with no jump to the next city. Pinned in Task 4 (`camera at a paused leg position`).
5. **A trip whose travel doc is missing or has the wrong length** (cities added after the backfill) draws extra legs as car instead of crashing. Pinned in Task 3 (`legModeAt out of range`).

---

### Task 1: Server — pure leg-mode decision

**Files:**
- Create: `functions/src/legModes.ts`
- Test: `__tests__/functions/legModes.test.ts`

**Interfaces:**
- Consumes: `foldName` from `functions/src/bookingMatch.ts`; `airportInfo(iata)` from `functions/src/airportInfo.ts` (returns `{lat,lng,country}|null`); `bookingDate(kind, b)` and `tripStartDay(trip)` from `functions/src/bookingStops.ts`.
- Produces:
  - `export type LegMode = 'plane' | 'train' | 'bus' | 'ferry'`
  - `export interface LegCity { name: string; lat: number | null; lng: number | null; nights: number | null }`
  - `export interface LegBooking { kind: 'boarding_pass' | 'reservation'; data: Record<string, any> }`
  - `export function tripCities(trip: Record<string, any>): LegCity[]`
  - `export function cityNights(cities: LegCity[], dayCities: number[]): number[]`
  - `export function arrivalDays(start: string | null, nights: number[]): (string | null)[]` (index i = arrival day of city i; index 0 = start)
  - `export function legModes(cities: LegCity[], nights: number[], start: string | null, bookings: LegBooking[]): (LegMode | null)[]`
  - `export function legInputsChanged(before?: Record<string, any>, after?: Record<string, any>): boolean`
  - `export const sameModes = (a: unknown, b: (LegMode|null)[]) => boolean`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/functions/legModes.test.ts
import { tripCities, cityNights, arrivalDays, legModes, legInputsChanged, sameModes, type LegCity, type LegBooking } from '../../functions/src/legModes';

const city = (name: string, lat: number, lng: number, nights: number | null = 2): LegCity => ({ name, lat, lng, nights });
const PRG = city('Prague', 50.08, 14.43, 3);
const BUD = city('Budapest', 47.5, 19.04, 3);
const VIE = city('Vienna', 48.21, 16.37, 2);
const rail = (checkIn: string, placeCity: string, transitMode = 'train'): LegBooking => ({ kind: 'reservation', data: { checkIn, placeCity, transitMode, type: 'activity' } });
const flight = (localDate: string, destination: string): LegBooking => ({ kind: 'boarding_pass', data: { localDate, destination, departureTime: `${localDate}T09:00:00Z` } });

describe('tripCities', () => {
  it('reads destination then additionalDestinations', () => {
    const t = { destination: { name: 'Prague', lat: 50, lng: 14, nights: 3 }, additionalDestinations: [{ name: 'Budapest', lat: 47, lng: 19 }] };
    expect(tripCities(t)).toEqual([{ name: 'Prague', lat: 50, lng: 14, nights: 3 }, { name: 'Budapest', lat: 47, lng: 19, nights: null }]);
  });
});

describe('cityNights', () => {
  it('uses saved nights when every city has them', () => {
    expect(cityNights([PRG, BUD, VIE], [])).toEqual([3, 3, 2]);
  });
  it('falls back to days per city (last city minus its departure day)', () => {
    const cs = [city('A', 0, 0, null), city('B', 0, 1, null)];
    expect(cityNights(cs, [0, 0, 1, 1, 1])).toEqual([2, 2]);
  });
});

describe('arrivalDays', () => {
  it('start + nights before each city', () => {
    expect(arrivalDays('2026-11-18', [3, 3, 2])).toEqual(['2026-11-18', '2026-11-21', '2026-11-24']);
  });
  it('undated trip → all null', () => {
    expect(arrivalDays(null, [3, 3])).toEqual([null, null]);
  });
});

describe('legModes', () => {
  const cities = [PRG, BUD, VIE];
  const nights = [3, 3, 2];
  const start = '2026-11-18';
  it('length is cities − 1', () => {
    expect(legModes(cities, nights, start, [])).toEqual([null, null]);
  });
  it('a train ticket on the arrival day to the next city', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest')])).toEqual(['train', null]);
  });
  it('bus and ferry modes', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest', 'bus'), rail('2026-11-24', 'Wien', 'ferry')])).toEqual(['bus', 'ferry']);
  });
  it('city aliases (Wien = Vienna)', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-24', 'Wien')])).toEqual([null, 'train']);
  });
  it('wrong day is ignored (an overnight train booked the night before)', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-20', 'Budapest')])).toEqual([null, null]);
  });
  it('a flight whose destination airport is within 100 km', () => {
    expect(legModes(cities, nights, start, [flight('2026-11-21', 'BUD')])).toEqual(['plane', null]);
  });
  it('a flight to an airport beyond 100 km is not this leg', () => {
    expect(legModes(cities, nights, start, [flight('2026-11-21', 'CDG')])).toEqual([null, null]);
  });
  it('a reservation without transitMode (a hotel) never counts', () => {
    const hotel: LegBooking = { kind: 'reservation', data: { checkIn: '2026-11-21', placeCity: 'Budapest', type: 'hotel' } };
    expect(legModes(cities, nights, start, [hotel])).toEqual([null, null]);
  });
  it('priority: plane > train > ferry > bus when several match', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest', 'bus'), rail('2026-11-21', 'Budapest'), flight('2026-11-21', 'BUD')])).toEqual(['plane', null]);
  });
  it('undated trip → all null', () => {
    expect(legModes(cities, nights, null, [rail('2026-11-21', 'Budapest')])).toEqual([null, null]);
  });
  it('single city → empty', () => {
    expect(legModes([PRG], [3], start, [])).toEqual([]);
  });
});

describe('legInputsChanged', () => {
  const t = { startDate: { toMillis: () => 1 }, startDay: '2026-11-18', destination: { name: 'Prague', nights: 3 }, additionalDestinations: [{ name: 'Budapest', nights: 2 }], collaborators: [] };
  it('created / deleted', () => {
    expect(legInputsChanged(undefined, t)).toBe(true);
    expect(legInputsChanged(t, undefined)).toBe(true);
  });
  it('a title change is not an input', () => {
    expect(legInputsChanged(t, { ...t, title: 'x' })).toBe(false);
  });
  it('nights, cities, start or members are inputs', () => {
    expect(legInputsChanged(t, { ...t, destination: { name: 'Prague', nights: 4 } })).toBe(true);
    expect(legInputsChanged(t, { ...t, startDay: '2026-11-19' })).toBe(true);
    expect(legInputsChanged(t, { ...t, collaborators: ['u2'] })).toBe(true);
  });
});

describe('sameModes', () => {
  it('compares arrays', () => {
    expect(sameModes(['train', null], ['train', null])).toBe(true);
    expect(sameModes(undefined, [])).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest __tests__/functions/legModes.test.ts`
Expected: FAIL, "Cannot find module '../../functions/src/legModes'"

- [ ] **Step 3: Implement**

```ts
// functions/src/legModes.ts
import { foldName } from './bookingMatch';
import { airportInfo } from './airportInfo';
import { bookingDate } from './bookingStops';

/**
 * How the traveller got from each city to the next (spec 2026-12-09-city-by-city-playback-design.md): from the
 * members' bookings linked to the trip. Only the mode is kept — no times, codes, seats or stations — so every viewer
 * of the trip's playback can see it. `null` = no booking found (the app draws a car).
 */
export type LegMode = 'plane' | 'train' | 'bus' | 'ferry';
export interface LegCity { name: string; lat: number | null; lng: number | null; nights: number | null }
export interface LegBooking { kind: 'boarding_pass' | 'reservation'; data: Record<string, any> }

const RANK: Record<LegMode, number> = { plane: 4, train: 3, ferry: 2, bus: 1 };
const AIRPORT_KM = 100;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function tripCities(trip: Record<string, any>): LegCity[] {
  const one = (d: any): LegCity => ({ name: String(d?.name ?? ''), lat: num(d?.lat), lng: num(d?.lng), nights: num(d?.nights) });
  return [trip.destination, ...((trip.additionalDestinations ?? []) as any[])].filter(Boolean).map(one);
}

export function cityNights(cities: LegCity[], dayCities: number[]): number[] {
  if (cities.every((c) => typeof c.nights === 'number' && c.nights >= 1)) return cities.map((c) => c.nights as number);
  const n = cities.length;
  return cities.map((_, i) => {
    const days = dayCities.filter((c) => c === i).length;
    return Math.max(1, i === n - 1 ? days - 1 : days);
  });
}

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function arrivalDays(start: string | null, nights: number[]): (string | null)[] {
  let before = 0;
  return nights.map((n) => {
    const day = start ? addDays(start, before) : null;
    before += n;
    return day;
  });
}

function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The mode a booking gives the leg into `to`, or null when it isn't that leg's booking. */
function modeFor(b: LegBooking, to: LegCity): LegMode | null {
  if (b.kind === 'boarding_pass') {
    const a = typeof b.data.destination === 'string' ? airportInfo(b.data.destination) : null;
    if (!a || to.lat == null || to.lng == null) return null;
    return km(a.lat, a.lng, to.lat, to.lng) <= AIRPORT_KM ? 'plane' : null;
  }
  const mode = b.data.transitMode;
  if (mode !== 'train' && mode !== 'bus' && mode !== 'ferry') return null;
  const place = typeof b.data.placeCity === 'string' ? b.data.placeCity : '';
  return place && foldName(place) === foldName(to.name) ? mode : null;
}

export function legModes(cities: LegCity[], nights: number[], start: string | null, bookings: LegBooking[]): (LegMode | null)[] {
  const arrive = arrivalDays(start, nights);
  return cities.slice(1).map((to, k) => {
    const day = arrive[k + 1];
    if (!day) return null;
    let best: LegMode | null = null;
    for (const b of bookings) {
      if (bookingDate(b.kind, b.data) !== day) continue;
      const m = modeFor(b, to);
      if (m && (!best || RANK[m] > RANK[best])) best = m;
    }
    return best;
  });
}

export function legInputsChanged(before?: Record<string, any>, after?: Record<string, any>): boolean {
  if (!before || !after) return true;
  const ms = (v: any) => (v && typeof v.toMillis === 'function' ? v.toMillis() : null);
  const key = (t: Record<string, any>) => JSON.stringify([
    ms(t.startDate), t.startDay ?? null, t.collaborators ?? [],
    tripCities(t).map((c) => [c.name, c.lat, c.lng, c.nights]),
  ]);
  return key(before) !== key(after);
}

export const sameModes = (a: unknown, b: (LegMode | null)[]) =>
  Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest __tests__/functions/legModes.test.ts`
Expected: PASS (all tests)

- [ ] **Step 5: Commit**

```bash
git add functions/src/legModes.ts __tests__/functions/legModes.test.ts
git commit -m "feat(playback): decide each leg's travel mode from linked bookings (pure)"
```

---

### Task 2: Server — write the modes (triggers, rules, backfill)

**Files:**
- Create: `functions/src/legModeFunctions.ts`
- Create: `scripts/backfill-leg-modes.mjs`
- Modify: `functions/src/sharedBookingFunctions.ts` (`onBookingWrite`: also sync leg modes for the old and new trip)
- Modify: `functions/src/index.ts` (export the trip trigger)
- Modify: `firestore.rules` (a `travel/{docId}` block beside `routes/{docId}`)
- Modify: `functions/src/deleteAccount.ts` only if it deletes trips' subcollections by name list (check with `grep -n "routes" functions/src/deleteAccount.ts`; if it lists `routes`, add `travel` next to it)

**Interfaces:**
- Consumes: Task 1's `tripCities`, `cityNights`, `legModes`, `legInputsChanged`, `sameModes`, `LegBooking`; `tripStartDay` from `functions/src/bookingStops.ts`.
- Produces:
  - `export async function syncLegModes(tripId: string): Promise<'written' | 'unchanged' | 'deleted' | 'skipped'>`
  - `export const onTripWrittenLegModes` (Cloud Function)

- [ ] **Step 1: Write the wiring**

```ts
// functions/src/legModeFunctions.ts
import * as admin from 'firebase-admin';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { cityNights, legInputsChanged, legModes, sameModes, tripCities, type LegBooking } from './legModes';
import { tripStartDay } from './bookingStops';

const db = admin.firestore();
const docPath = (tripId: string) => `trips/${tripId}/travel/legModes`;

/**
 * Recompute and store a trip's leg modes (only when they changed). A trip with < 2 cities, or a deleted trip,
 * has no travel doc. Bookings: every member's passes and reservations linked to the trip.
 */
export async function syncLegModes(tripId: string): Promise<'written' | 'unchanged' | 'deleted' | 'skipped'> {
  const ref = db.doc(docPath(tripId));
  const trip = (await db.doc(`trips/${tripId}`).get()).data();
  const cities = trip ? tripCities(trip) : [];
  if (!trip || cities.length < 2) {
    const had = (await ref.get()).exists;
    if (had) await ref.delete();
    return had ? 'deleted' : 'skipped';
  }
  const members = new Set<string>([trip.authorUid, ...((trip.collaborators ?? []) as string[])].filter(Boolean));
  const bookings: LegBooking[] = [];
  for (const [kind, col] of [['boarding_pass', 'boarding_passes'], ['reservation', 'reservations']] as const) {
    const snap = await db.collection(col).where('tripId', '==', tripId).get();
    snap.docs.forEach((d) => { if (members.has(d.get('ownerUid'))) bookings.push({ kind, data: d.data() }); });
  }
  const allNumbered = cities.every((c) => typeof c.nights === 'number' && c.nights >= 1);
  const dayCities = allNumbered ? [] : (await db.collection(`trips/${tripId}/days`).orderBy('dayNumber').get())
    .docs.map((d) => (typeof d.get('destinationIndex') === 'number' ? d.get('destinationIndex') : 0));
  const modes = legModes(cities, cityNights(cities, dayCities), tripStartDay(trip), bookings);
  const current = (await ref.get()).data();
  if (sameModes(current?.modes, modes)) return 'unchanged';
  await ref.set({ modes, updatedAtMs: Date.now() });
  return 'written';
}

/** Cities, nights, dates or members changed (or the trip was created / deleted): the legs may have changed. */
export const onTripWrittenLegModes = onDocumentWritten('trips/{tripId}', async (event) => {
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!legInputsChanged(before, after)) return;
  await syncLegModes(event.params.tripId);
});
```

- [ ] **Step 2: Hook into booking writes**

In `functions/src/sharedBookingFunctions.ts`, add the import and extend `onBookingWrite` after `syncBooking(...)`:

```ts
import { syncLegModes } from './legModeFunctions';
```

```ts
  await syncBooking(kind, id, before, after);
  // The trip's leg modes (city-by-city playback) follow its linked bookings — old and new trip on a move.
  const trips = new Set([before?.tripId, after?.tripId].filter((t): t is string => typeof t === 'string' && !!t));
  for (const t of trips) {
    try { await syncLegModes(t); } catch (err) { console.error('[legModes] sync failed', t, err); }
  }
```

In `functions/src/index.ts`, beside the other booking exports:

```ts
export { onTripWrittenLegModes } from './legModeFunctions';
```

- [ ] **Step 3: Rules**

In `firestore.rules`, directly after the `match /routes/{docId} { … }` block (inside `match /trips/{tripId}`), add:

```
      // Each leg's travel mode for the city-by-city playback (functions/src/legModes.ts): only the
      // modes, no booking details, readable by whoever can read the trip. Server-written only.
      match /travel/{docId} {
        function travelTrip() {
          return get(/databases/$(database)/documents/trips/$(tripId));
        }
        allow read: if travelTrip().data.visibility == 'public'
          || isOwner(travelTrip().data.authorUid)
          || (travelTrip().data.visibility == 'followers' && isFollowerOf(travelTrip().data.authorUid))
          || request.auth.uid in travelTrip().data.collaborators;
        allow write: if false;
      }
```

- [ ] **Step 4: Backfill script**

```js
// scripts/backfill-leg-modes.mjs
// Usage: (cd functions && npm run build) && node scripts/backfill-leg-modes.mjs [--dry-run] [--trip ID]
import { createRequire } from 'node:module';
import os from 'node:os';
const require = createRequire(import.meta.url);
const admin = require('../functions/node_modules/firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(`${os.homedir()}/.config/supernova/service-account.json`)) });
const { tripCities, cityNights, legModes, sameModes } = require('../functions/lib/legModes.js');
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
  const bookings = [];
  for (const [kind, col] of [['boarding_pass', 'boarding_passes'], ['reservation', 'reservations']]) {
    (await db.collection(col).where('tripId', '==', t.id).get()).docs.forEach((d) => { if (members.has(d.get('ownerUid'))) bookings.push({ kind, data: d.data() }); });
  }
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
```

- [ ] **Step 5: Verify build, rules, and the owner's trip (dry run — reads only)**

Run: `cd functions && npm run build && cd .. && node scripts/backfill-leg-modes.mjs --dry-run --trip NEfkwEO3AmnR56MhqFNs`
Expected: build succeeds, and either a line ending `["train","train","train","train","train","train"]` or a count of 0 if the train tickets aren't linked to the trip. In the second case, record in the ledger which legs were null and why (no `tripId` link, no `transitMode`, different day); that's data, not a code bug.

Run: `npx firebase deploy --only firestore:rules --dry-run 2>&1 | tail -5`
Expected: "rules file firestore.rules compiled successfully" and no deploy (a dry run only validates).

- [ ] **Step 6: Run the whole suite and commit**

Run: `npx jest 2>&1 | tail -5`
Expected: all suites pass.

```bash
git add functions/src/legModeFunctions.ts functions/src/sharedBookingFunctions.ts functions/src/index.ts firestore.rules scripts/backfill-leg-modes.mjs
git commit -m "feat(playback): keep trips' leg modes in travel/legModes (triggers, rules, backfill)"
```

---

### Task 3: App — pure city plan, photos, cards, leg lines

**Files:**
- Create: `utils/cityPlayback.ts`
- Modify: `utils/playback.ts` (`StopPhoto` gains `rating?: number | null`; `stopPhotos` passes a review's rating)
- Modify: `hooks/useStopPhotos.ts` (keep `rating` from the review)
- Test: `__tests__/utils/cityPlayback.test.ts`

**Interfaces:**
- Consumes: `greatCircleArc(a, b, steps)` and `haversineMeters(a, b)` from `utils/tripRoutes.ts`; `StopPhoto` from `utils/playback.ts`.
- Produces (all exported from `utils/cityPlayback.ts`):
  - `export type LegMode = 'plane' | 'train' | 'bus' | 'ferry' | 'car'`
  - `export interface PlaybackCity { index: number; name: string; country: string; countryCode: string | null; nights: number | null; lat: number; lng: number; dayIds: string[]; placeCount: number }`
  - `export interface CityStopPhoto { stopId: string; dayIndex: number; order: number; placeKey: string; placeName: string; rating: number | null; url: string }`
  - `export interface PlannedPhoto { url: string; place: string }`
  - `export type Phase = { kind: 'opening'; at: number; ms: number } | { kind: 'arrive'; city: number; at: number; ms: number } | { kind: 'photo'; city: number; photo: PlannedPhoto; n: number; at: number; ms: number } | { kind: 'circle'; city: number; at: number; ms: number } | { kind: 'leg'; from: number; to: number; mode: LegMode; km: number; at: number; ms: number } | { kind: 'end'; at: number; ms: number }`
  - `export interface CityPlan { phases: Phase[]; totalMs: number; cityStarts: number[] }`
  - `export const usesCityPlayback = (cityCount: number) => cityCount >= 2`
  - `export function legModeAt(modes: unknown, i: number): LegMode`
  - `export function legDurationMs(km: number, film: boolean): number`
  - `export function photoLimit(film: boolean, cityCount: number): number`
  - `export function cityPhotos(photos: CityStopPhoto[], limit: number): PlannedPhoto[]`
  - `export function openingEyebrow(cities: PlaybackCity[], days: number): string`
  - `export function arriveCard(c: PlaybackCity, last: boolean): string`
  - `export function circleCard(c: PlaybackCity): string`
  - `export function legCard(mode: LegMode, to: PlaybackCity, km: number): string`
  - `export function cityPlan(cities: PlaybackCity[], modes: unknown, photosByCity: PlannedPhoto[][], film: boolean): CityPlan`
  - `export function phaseAt(plan: CityPlan, ms: number): { index: number; phase: Phase; t: number }`
  - `export function cityAt(plan: CityPlan, ms: number): number`
  - `export function legLine(from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: LegMode): [number, number][]`
  - `export function pointAlong(line: [number, number][], t: number): [number, number]`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/utils/cityPlayback.test.ts
import {
  usesCityPlayback, legModeAt, legDurationMs, photoLimit, cityPhotos, openingEyebrow, arriveCard, circleCard, legCard,
  cityPlan, phaseAt, cityAt, legLine, pointAlong, type PlaybackCity, type CityStopPhoto,
} from '@/utils/cityPlayback';

const c = (index: number, name: string, country: string, nights: number | null, lat: number, lng: number, placeCount = 5): PlaybackCity =>
  ({ index, name, country, countryCode: country.slice(0, 2).toUpperCase(), nights, lat, lng, dayIds: [`d${index}`], placeCount });
const PRG = c(0, 'Prague', 'Czechia', 3, 50.08, 14.43);
const BUD = c(1, 'Budapest', 'Hungary', 3, 47.5, 19.04);
const VIE = c(2, 'Vienna', 'Austria', 2, 48.21, 16.37, 9);
const p = (stopId: string, dayIndex: number, order: number, placeKey: string, rating: number | null, url = `${stopId}.jpg`): CityStopPhoto =>
  ({ stopId, dayIndex, order, placeKey, placeName: placeKey, rating, url });

describe('usesCityPlayback', () => {
  it('two or more cities', () => {
    expect(usesCityPlayback(1)).toBe(false);
    expect(usesCityPlayback(2)).toBe(true);
  });
});

describe('legModeAt', () => {
  it('reads a stored mode', () => expect(legModeAt(['train', 'plane'], 1)).toBe('plane'));
  it('null, unknown or out of range → car', () => {
    expect(legModeAt(['train', null], 1)).toBe('car');
    expect(legModeAt(['rocket'], 0)).toBe('car');
    expect(legModeAt(['train'], 3)).toBe('car');
    expect(legModeAt(undefined, 0)).toBe('car');
  });
});

describe('legDurationMs', () => {
  it('4 s up to 200 km, 6 s from 800 km, linear between', () => {
    expect(legDurationMs(150, false)).toBe(4000);
    expect(legDurationMs(500, false)).toBe(5000);
    expect(legDurationMs(1200, false)).toBe(6000);
  });
  it('film legs are 3 s', () => expect(legDurationMs(1200, true)).toBe(3000));
});

describe('photoLimit', () => {
  it('5 playback, 3 film, 3 when > 12 cities', () => {
    expect(photoLimit(false, 7)).toBe(5);
    expect(photoLimit(true, 7)).toBe(3);
    expect(photoLimit(false, 13)).toBe(3);
  });
});

describe('cityPhotos', () => {
  it('highest rating first, unrated last', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', null), p('b', 0, 1, 'B', 5), p('c', 0, 2, 'C', 3)], 5);
    expect(out.map((x) => x.place)).toEqual(['B', 'C', 'A']);
  });
  it('one photo per place on the first pass', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5, 'a1.jpg'), p('a', 0, 0, 'A', 5, 'a2.jpg'), p('b', 0, 1, 'B', 4)], 2);
    expect(out.map((x) => x.url)).toEqual(['a1.jpg', 'b.jpg']);
  });
  it('second pass fills up when places run out', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5, 'a1.jpg'), p('a', 0, 0, 'A', 5, 'a2.jpg')], 3);
    expect(out.map((x) => x.url)).toEqual(['a1.jpg', 'a2.jpg']);
  });
  it('round-robin across days', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5), p('b', 0, 1, 'B', 5), p('c', 1, 0, 'C', 4)], 2);
    expect(out.map((x) => x.place)).toEqual(['A', 'C']);
  });
  it('respects the limit and handles none', () => {
    expect(cityPhotos([], 5)).toEqual([]);
    expect(cityPhotos([p('a', 0, 0, 'A', 1), p('b', 0, 1, 'B', 1), p('c', 0, 2, 'C', 1)], 2)).toHaveLength(2);
  });
  it('same city twice: each visit only gets the photos passed for it', () => {
    // The caller groups photos by city *visit* (PlaybackCity.dayIds); this pins that cityPhotos never mixes inputs.
    expect(cityPhotos([p('x', 0, 0, 'X', 5)], 5).map((q) => q.place)).toEqual(['X']);
  });
});

describe('cards', () => {
  it('opening eyebrow with and without countries', () => {
    expect(openingEyebrow([PRG, BUD, VIE], 17)).toBe('3 CITIES · 3 COUNTRIES · 17 DAYS');
    expect(openingEyebrow([VIE, { ...VIE, index: 1, name: 'Salzburg' }], 4)).toBe('2 CITIES · 4 DAYS');
  });
  it('arrive card, last city without nights', () => {
    expect(arriveCard(PRG, false)).toBe('PRAGUE · CZECHIA · 3 NIGHTS');
    expect(arriveCard({ ...PRG, nights: 1 }, false)).toBe('PRAGUE · CZECHIA · 1 NIGHT');
    expect(arriveCard(VIE, true)).toBe('VIENNA · AUSTRIA');
  });
  it('circle card', () => expect(circleCard(VIE)).toBe('Vienna · 2 nights · 9 places'));
  it('leg card rounds km to 10', () => expect(legCard('train', BUD, 443)).toBe('By train to Budapest · 440 km'));
});

describe('cityPlan', () => {
  const photos = [[{ url: 'a', place: 'A' }, { url: 'b', place: 'B' }], [], [{ url: 'c', place: 'C' }]];
  it('phase order: opening, arrive, photos | circle, leg … end', () => {
    const plan = cityPlan([PRG, BUD, VIE], ['train', null], photos, false);
    expect(plan.phases.map((x) => x.kind)).toEqual(['opening', 'arrive', 'photo', 'photo', 'leg', 'arrive', 'circle', 'leg', 'arrive', 'photo', 'end']);
  });
  it('durations and total (playback)', () => {
    const plan = cityPlan([PRG, BUD], ['train'], [[{ url: 'a', place: 'A' }], []], false);
    // 3000 + 3000 + 2500 + leg(~443 km → 4738) + 3000 + 4000 + 2000
    const leg = plan.phases.find((x) => x.kind === 'leg')!;
    expect(leg.ms).toBeGreaterThan(4000);
    expect(leg.ms).toBeLessThan(6000);
    expect(plan.totalMs).toBe(3000 + 3000 + 2500 + leg.ms + 3000 + 4000 + 2000);
  });
  it('film timings', () => {
    const plan = cityPlan([PRG, BUD], ['plane'], [[{ url: 'a', place: 'A' }], []], true);
    expect(plan.phases.filter((x) => x.kind === 'arrive').every((x) => x.ms === 2000)).toBe(true);
    expect(plan.phases.find((x) => x.kind === 'photo')!.ms).toBe(2000);
    expect(plan.phases.find((x) => x.kind === 'leg')!.ms).toBe(3000);
  });
  it('legs carry their mode (missing → car)', () => {
    const plan = cityPlan([PRG, BUD, VIE], ['train'], [[], [], []], false);
    expect(plan.phases.filter((x) => x.kind === 'leg').map((x) => (x as { mode: string }).mode)).toEqual(['train', 'car']);
  });
  it('cityStarts point at each arrive phase', () => {
    const plan = cityPlan([PRG, BUD, VIE], [], photos, false);
    expect(plan.cityStarts).toEqual(plan.phases.filter((x) => x.kind === 'arrive').map((x) => x.at));
  });
});

describe('phaseAt / cityAt', () => {
  const plan = cityPlan([PRG, BUD], ['train'], [[{ url: 'a', place: 'A' }], []], false);
  it('finds the phase and the fraction through it', () => {
    expect(phaseAt(plan, 0).phase.kind).toBe('opening');
    const at = phaseAt(plan, 3000 + 1500);
    expect(at.phase.kind).toBe('arrive');
    expect(at.t).toBeCloseTo(0.5);
    expect(phaseAt(plan, plan.totalMs + 10).phase.kind).toBe('end');
  });
  it('cityAt is the latest city whose arrive has started', () => {
    expect(cityAt(plan, 0)).toBe(0);
    expect(cityAt(plan, plan.cityStarts[1] + 1)).toBe(1);
  });
});

describe('legLine / pointAlong', () => {
  it('starts and ends at the cities', () => {
    for (const mode of ['train', 'plane', 'car'] as const) {
      const line = legLine(PRG, BUD, mode);
      expect(line[0]).toEqual([PRG.lng, PRG.lat]);
      expect(line[line.length - 1]).toEqual([BUD.lng, BUD.lat]);
    }
  });
  it('pointAlong ends', () => {
    const line = legLine(PRG, BUD, 'train');
    expect(pointAlong(line, 0)).toEqual(line[0]);
    expect(pointAlong(line, 1)).toEqual(line[line.length - 1]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest __tests__/utils/cityPlayback.test.ts`
Expected: FAIL, "Cannot find module '@/utils/cityPlayback'"

- [ ] **Step 3: Implement `utils/cityPlayback.ts`**

```ts
// utils/cityPlayback.ts
import { greatCircleArc, haversineMeters } from '@/utils/tripRoutes';

/**
 * City-by-city playback (spec docs/superpowers/specs/2026-12-09-city-by-city-playback-design.md): a multi-city trip
 * plays as opening → per city (arrive, photos or a circle) → the leg to the next city by how they travelled → end.
 * Everything here is pure: TripMapView runs the clock (utils/cityClock) and moves the camera from these phases.
 */
export type LegMode = 'plane' | 'train' | 'bus' | 'ferry' | 'car';
export interface PlaybackCity { index: number; name: string; country: string; countryCode: string | null; nights: number | null; lat: number; lng: number; dayIds: string[]; placeCount: number }
export interface CityStopPhoto { stopId: string; dayIndex: number; order: number; placeKey: string; placeName: string; rating: number | null; url: string }
export interface PlannedPhoto { url: string; place: string }
export type Phase =
  | { kind: 'opening'; at: number; ms: number }
  | { kind: 'arrive'; city: number; at: number; ms: number }
  | { kind: 'photo'; city: number; photo: PlannedPhoto; n: number; at: number; ms: number }
  | { kind: 'circle'; city: number; at: number; ms: number }
  | { kind: 'leg'; from: number; to: number; mode: LegMode; km: number; at: number; ms: number }
  | { kind: 'end'; at: number; ms: number };
export interface CityPlan { phases: Phase[]; totalMs: number; cityStarts: number[] }

const MODES = new Set(['plane', 'train', 'bus', 'ferry']);
export const usesCityPlayback = (cityCount: number) => cityCount >= 2;

export function legModeAt(modes: unknown, i: number): LegMode {
  const m = Array.isArray(modes) ? modes[i] : null;
  return typeof m === 'string' && MODES.has(m) ? (m as LegMode) : 'car';
}

export function legDurationMs(km: number, film: boolean): number {
  if (film) return 3000;
  const t = Math.min(1, Math.max(0, (km - 200) / 600));
  return Math.round(4000 + t * 2000);
}

export const photoLimit = (film: boolean, cityCount: number) => (film || cityCount > 12 ? 3 : 5);

export function cityPhotos(photos: CityStopPhoto[], limit: number): PlannedPhoto[] {
  const ranked = [...photos].sort((a, b) =>
    (b.rating ?? -1) - (a.rating ?? -1) || a.dayIndex - b.dayIndex || a.order - b.order);
  const days = [...new Set(ranked.map((x) => x.dayIndex))].sort((a, b) => a - b);
  const out: CityStopPhoto[] = [];
  const usedPlaces = new Set<string>();
  const usedUrls = new Set<string>();
  // Pass 1: one per place, round-robin across days (each day offers its best unused place in turn).
  let progress = true;
  while (out.length < limit && progress) {
    progress = false;
    for (const d of days) {
      if (out.length >= limit) break;
      const next = ranked.find((x) => x.dayIndex === d && !usedPlaces.has(x.placeKey));
      if (next) { out.push(next); usedPlaces.add(next.placeKey); usedUrls.add(next.url); progress = true; }
    }
  }
  // Pass 2: only when short — the remaining photos in rank order.
  for (const x of ranked) {
    if (out.length >= limit) break;
    if (!usedUrls.has(x.url)) { out.push(x); usedUrls.add(x.url); }
  }
  return out.map((x) => ({ url: x.url, place: x.placeName }));
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 'S'}`;

export function openingEyebrow(cities: PlaybackCity[], days: number): string {
  const countries = new Set(cities.map((x) => x.countryCode ?? x.country)).size;
  return [plural(cities.length, 'CITY').replace('CITYS', 'CITIES'), countries > 1 ? plural(countries, 'COUNTRY').replace('COUNTRYS', 'COUNTRIES') : null, plural(days, 'DAY')]
    .filter(Boolean).join(' · ');
}

export function arriveCard(c: PlaybackCity, last: boolean): string {
  const head = `${c.name.toUpperCase()} · ${c.country.toUpperCase()}`;
  return last || !c.nights ? head : `${head} · ${plural(c.nights, 'NIGHT')}`;
}

export function circleCard(c: PlaybackCity): string {
  const nights = c.nights ? ` · ${c.nights} night${c.nights === 1 ? '' : 's'}` : '';
  return `${c.name}${nights} · ${c.placeCount} place${c.placeCount === 1 ? '' : 's'}`;
}

export function legCard(mode: LegMode, to: PlaybackCity, km: number): string {
  return `By ${mode} to ${to.name} · ${Math.round(km / 10) * 10} km`;
}

export function cityPlan(cities: PlaybackCity[], modes: unknown, photosByCity: PlannedPhoto[][], film: boolean): CityPlan {
  const phases: Phase[] = [];
  const cityStarts: number[] = [];
  let at = 0;
  const push = (ph: Phase) => { phases.push(ph); at += ph.ms; };
  push({ kind: 'opening', at, ms: 3000 });
  cities.forEach((city, i) => {
    cityStarts.push(at);
    push({ kind: 'arrive', city: i, at, ms: film ? 2000 : 3000 });
    const photos = photosByCity[i] ?? [];
    if (photos.length) photos.forEach((photo, n) => push({ kind: 'photo', city: i, photo, n, at, ms: film ? 2000 : 2500 }));
    else push({ kind: 'circle', city: i, at, ms: 4000 });
    const next = cities[i + 1];
    if (next) {
      const km = haversineMeters(city, next) / 1000;
      push({ kind: 'leg', from: i, to: i + 1, mode: legModeAt(modes, i), km, at, ms: legDurationMs(km, film) });
    }
  });
  push({ kind: 'end', at, ms: 2000 });
  return { phases, totalMs: at, cityStarts };
}

export function phaseAt(plan: CityPlan, ms: number): { index: number; phase: Phase; t: number } {
  const clamped = Math.max(0, Math.min(ms, plan.totalMs));
  let index = plan.phases.findIndex((ph) => clamped < ph.at + ph.ms);
  if (index < 0) index = plan.phases.length - 1;
  const phase = plan.phases[index];
  return { index, phase, t: Math.min(1, Math.max(0, (clamped - phase.at) / (phase.ms || 1))) };
}

export function cityAt(plan: CityPlan, ms: number): number {
  let city = 0;
  plan.cityStarts.forEach((start, i) => { if (ms >= start) city = i; });
  return city;
}

/** The line a leg is drawn on: planes a high great-circle arc, trains / ferries a gentle curve, road modes a curve too
 * (TripMapView swaps in the cached road route when it has one). Endpoints are exact. */
export function legLine(from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: LegMode): [number, number][] {
  if (mode === 'plane') {
    const arc = greatCircleArc(from, to, 48);
    arc[0] = [from.lng, from.lat];
    arc[arc.length - 1] = [to.lng, to.lat];
    return arc;
  }
  const bulge = mode === 'train' || mode === 'ferry' ? 0.12 : 0.06;
  const mx = (from.lng + to.lng) / 2 - (to.lat - from.lat) * bulge;
  const my = (from.lat + to.lat) / 2 + (to.lng - from.lng) * bulge;
  const pts: [number, number][] = [];
  for (let k = 0; k <= 48; k++) {
    const t = k / 48;
    const u = 1 - t;
    pts.push([u * u * from.lng + 2 * u * t * mx + t * t * to.lng, u * u * from.lat + 2 * u * t * my + t * t * to.lat]);
  }
  return pts;
}

export function pointAlong(line: [number, number][], t: number): [number, number] {
  if (line.length === 0) return [0, 0];
  if (t <= 0) return line[0];
  if (t >= 1) return line[line.length - 1];
  const seg: number[] = [0];
  for (let k = 1; k < line.length; k++) {
    seg.push(seg[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
  }
  const goal = t * seg[seg.length - 1];
  const k = seg.findIndex((s) => s >= goal);
  const f = (goal - seg[k - 1]) / (seg[k] - seg[k - 1] || 1);
  return [line[k - 1][0] + (line[k][0] - line[k - 1][0]) * f, line[k - 1][1] + (line[k][1] - line[k - 1][1]) * f];
}
```

- [ ] **Step 4: Ratings on stop photos**

In `utils/playback.ts`:
- Change `export interface StopPhoto { url: string; uid: string; name: string; avatarUrl: string | null }` to `export interface StopPhoto { url: string; uid: string; name: string; avatarUrl: string | null; rating?: number | null }`.
- Change the `reviews` parameter type to `{ uid: string; placeId: string; photoUrls: string[]; moderationHidden?: boolean; rating?: number | null }[]`.
- Change the push line to `for (const url of r.photoUrls) list.push({ url, ...who(r.uid), rating: r.rating ?? null });`.

In `hooks/useStopPhotos.ts`:
- Change the reviews array type the same way.
- Change the push to `reviews.push({ uid: String(r.authorUid), placeId: r.placeId, photoUrls: r.photoUrls, moderationHidden: r.moderationHidden === true, rating: typeof r.rating === 'number' ? r.rating : null });`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest __tests__/utils/cityPlayback.test.ts __tests__/utils/playback.test.ts`
Expected: PASS. If `__tests__/utils/playback.test.ts` compares `StopPhoto` objects with `toEqual`, the added `rating: null` makes it fail. In that case update its expected objects to include `rating: null` for review photos, and ledger a Ruling.

- [ ] **Step 6: Commit**

```bash
git add utils/cityPlayback.ts utils/playback.ts hooks/useStopPhotos.ts __tests__/utils/cityPlayback.test.ts __tests__/utils/playback.test.ts
git commit -m "feat(playback): plan a multi-city playback as timed phases; photos ranked by rating"
```

---

### Task 4: App — the clock and the camera (pure)

**Files:**
- Create: `utils/cityClock.ts`
- Test: `__tests__/utils/cityClock.test.ts`

**Interfaces:**
- Consumes: Task 3's `CityPlan`, `Phase`, `PlaybackCity`, `phaseAt`, `legLine`, `pointAlong`, `LegMode`.
- Produces:
  - `export interface CityClock { status: 'idle' | 'playing' | 'paused' | 'done'; ms: number }`
  - `export type ClockAction = { type: 'play' } | { type: 'pause' } | { type: 'stop' } | { type: 'tick'; dt: number; totalMs: number } | { type: 'seek'; ms: number }`
  - `export const CLOCK_IDLE: CityClock`
  - `export function cityClock(s: CityClock, a: ClockAction): CityClock`
  - `export interface CityCamera { center: [number, number]; zoom: number; pitch: number; bearing: number }`
  - `export function cityCamera(plan: CityPlan, cities: PlaybackCity[], legLines: [number, number][][], ms: number): CityCamera`
  - `export function routeBounds(cities: PlaybackCity[]): { ne: [number, number]; sw: [number, number] }`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/utils/cityClock.test.ts
import { cityClock, CLOCK_IDLE, cityCamera, routeBounds } from '@/utils/cityClock';
import { cityPlan, legLine, type PlaybackCity } from '@/utils/cityPlayback';

const c = (index: number, name: string, lat: number, lng: number): PlaybackCity =>
  ({ index, name, country: 'X', countryCode: 'XX', nights: 2, lat, lng, dayIds: [], placeCount: 3 });
const cities = [c(0, 'Prague', 50.08, 14.43), c(1, 'Budapest', 47.5, 19.04)];
const plan = cityPlan(cities, ['train'], [[{ url: 'a', place: 'A' }], []], false);
const lines = [legLine(cities[0], cities[1], 'train')];

describe('cityClock', () => {
  it('play, tick, pause, resume, done', () => {
    let s = cityClock(CLOCK_IDLE, { type: 'play' });
    expect(s.status).toBe('playing');
    s = cityClock(s, { type: 'tick', dt: 1000, totalMs: plan.totalMs });
    expect(s.ms).toBe(1000);
    s = cityClock(s, { type: 'pause' });
    s = cityClock(s, { type: 'tick', dt: 1000, totalMs: plan.totalMs });
    expect(s.ms).toBe(1000);
    s = cityClock(cityClock(s, { type: 'play' }), { type: 'tick', dt: plan.totalMs, totalMs: plan.totalMs });
    expect(s).toEqual({ status: 'done', ms: plan.totalMs });
  });
  it('play after done restarts', () => {
    expect(cityClock({ status: 'done', ms: 99 }, { type: 'play' })).toEqual({ status: 'playing', ms: 0 });
  });
  it('seek clamps and keeps playing', () => {
    expect(cityClock({ status: 'paused', ms: 0 }, { type: 'seek', ms: -5 })).toEqual({ status: 'playing', ms: 0 });
  });
  it('stop resets', () => expect(cityClock({ status: 'playing', ms: 500 }, { type: 'stop' })).toEqual(CLOCK_IDLE));
  it('clock ignores media: ticks need only dt and the total (a photo that never loads cannot stall it)', () => {
    const s = cityClock({ status: 'playing', ms: 0 }, { type: 'tick', dt: 2500, totalMs: plan.totalMs });
    expect(s.ms).toBe(2500);
  });
});

describe('cityCamera', () => {
  it('opening frames the whole route from above', () => {
    const cam = cityCamera(plan, cities, lines, 100);
    expect(cam.pitch).toBe(0);
    expect(cam.zoom).toBeLessThan(8);
  });
  it('arrive ends close over the city', () => {
    const arrive = plan.phases.find((p) => p.kind === 'arrive')!;
    const cam = cityCamera(plan, cities, lines, arrive.at + arrive.ms - 1);
    expect(cam.zoom).toBeCloseTo(12.5, 0);
    expect(cam.center[0]).toBeCloseTo(cities[0].lng, 1);
  });
  it('camera at a paused leg position follows the icon on the line', () => {
    const leg = plan.phases.find((p) => p.kind === 'leg')!;
    const mid = cityCamera(plan, cities, lines, leg.at + leg.ms / 2);
    expect(mid.center[0]).toBeGreaterThan(cities[0].lng);
    expect(mid.center[0]).toBeLessThan(cities[1].lng);
    // The same ms always gives the same camera (pause/resume can't jump).
    expect(cityCamera(plan, cities, lines, leg.at + leg.ms / 2)).toEqual(mid);
  });
  it('photo phases drift the bearing slowly', () => {
    const photo = plan.phases.find((p) => p.kind === 'photo')!;
    const a = cityCamera(plan, cities, lines, photo.at).bearing;
    const b = cityCamera(plan, cities, lines, photo.at + photo.ms - 1).bearing;
    expect(Math.abs(b - a)).toBeGreaterThan(0);
    expect(Math.abs(b - a)).toBeLessThanOrEqual(20);
  });
});

describe('routeBounds', () => {
  it('covers every city', () => {
    const b = routeBounds(cities);
    expect(b.sw).toEqual([14.43, 47.5]);
    expect(b.ne).toEqual([19.04, 50.08]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest __tests__/utils/cityClock.test.ts`
Expected: FAIL, "Cannot find module '@/utils/cityClock'"

- [ ] **Step 3: Implement**

```ts
// utils/cityClock.ts
import { phaseAt, pointAlong, type CityPlan, type PlaybackCity } from '@/utils/cityPlayback';

/** The city-by-city playback's clock (pure). Only time moves it — never media — so a slow photo can't stall it. */
export interface CityClock { status: 'idle' | 'playing' | 'paused' | 'done'; ms: number }
export type ClockAction =
  | { type: 'play' } | { type: 'pause' } | { type: 'stop' }
  | { type: 'tick'; dt: number; totalMs: number }
  | { type: 'seek'; ms: number };
export const CLOCK_IDLE: CityClock = { status: 'idle', ms: 0 };

export function cityClock(s: CityClock, a: ClockAction): CityClock {
  switch (a.type) {
    case 'play': return s.status === 'done' || s.status === 'idle' ? { status: 'playing', ms: s.status === 'done' ? 0 : s.ms } : { ...s, status: 'playing' };
    case 'pause': return s.status === 'playing' ? { ...s, status: 'paused' } : s;
    case 'stop': return CLOCK_IDLE;
    case 'seek': return { status: 'playing', ms: Math.max(0, a.ms) };
    case 'tick': {
      if (s.status !== 'playing') return s;
      const ms = s.ms + a.dt;
      return ms >= a.totalMs ? { status: 'done', ms: a.totalMs } : { ...s, ms };
    }
  }
}

export interface CityCamera { center: [number, number]; zoom: number; pitch: number; bearing: number }

export function routeBounds(cities: PlaybackCity[]): { ne: [number, number]; sw: [number, number] } {
  const lngs = cities.map((c) => c.lng);
  const lats = cities.map((c) => c.lat);
  return { sw: [Math.min(...lngs), Math.min(...lats)], ne: [Math.max(...lngs), Math.max(...lats)] };
}

const CITY_ZOOM = 12.5;
const CITY_PITCH = 45;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** A zoom that roughly fits a span of degrees on a phone (Mapbox: 360° at zoom 0, ~390 pt wide). */
function zoomForSpan(deg: number): number {
  return Math.max(2, Math.min(10, Math.log2(360 / Math.max(deg, 0.01)) - 0.6));
}

/** Where the camera is at `ms` — a pure function of time, so a pause or a seek never makes it jump. */
export function cityCamera(plan: CityPlan, cities: PlaybackCity[], legLines: [number, number][][], ms: number): CityCamera {
  const { phase, t } = phaseAt(plan, ms);
  const b = routeBounds(cities);
  const overview: CityCamera = {
    center: [(b.sw[0] + b.ne[0]) / 2, (b.sw[1] + b.ne[1]) / 2],
    zoom: zoomForSpan(Math.max(b.ne[0] - b.sw[0], (b.ne[1] - b.sw[1]) * 1.6)),
    pitch: 0, bearing: 0,
  };
  const over = (i: number, bearing: number): CityCamera => ({ center: [cities[i].lng, cities[i].lat], zoom: CITY_ZOOM, pitch: CITY_PITCH, bearing });
  switch (phase.kind) {
    case 'opening':
    case 'end':
      return overview;
    case 'arrive': {
      const prevLeg = plan.phases.find((p) => p.kind === 'leg' && p.to === phase.city);
      const from = prevLeg ? { center: [cities[phase.city].lng, cities[phase.city].lat] as [number, number], zoom: 8, pitch: 30, bearing: 0 } : overview;
      const to = over(phase.city, 0);
      const e = ease(t);
      return { center: [lerp(from.center[0], to.center[0], e), lerp(from.center[1], to.center[1], e)], zoom: lerp(from.zoom, to.zoom, e), pitch: lerp(from.pitch, to.pitch, e), bearing: 0 };
    }
    case 'photo':
    case 'circle': {
      // A slow ~20° drift across the city's whole stay (all its photo / circle phases), never a spin.
      const stay = plan.phases.filter((p) => (p.kind === 'photo' || p.kind === 'circle') && p.city === phase.city);
      const start = stay[0].at;
      const span = stay.reduce((n, p) => n + p.ms, 0);
      return over(phase.city, ((ms - start) / (span || 1)) * 20);
    }
    case 'leg': {
      const line = legLines[phase.from] ?? [[cities[phase.from].lng, cities[phase.from].lat], [cities[phase.to].lng, cities[phase.to].lat]];
      const [lng, lat] = pointAlong(line, ease(t));
      const spanDeg = Math.max(Math.abs(cities[phase.to].lng - cities[phase.from].lng), Math.abs(cities[phase.to].lat - cities[phase.from].lat) * 1.6);
      // Lift off the city, cruise framing the leg, settle toward the next city's approach.
      const cruise = Math.min(zoomForSpan(spanDeg * 1.4), 9);
      const zoom = t < 0.2 ? lerp(CITY_ZOOM - 3, cruise, t / 0.2) : t > 0.8 ? lerp(cruise, 8, (t - 0.8) / 0.2) : cruise;
      return { center: [lng, lat], zoom, pitch: 30, bearing: 0 };
    }
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest __tests__/utils/cityClock.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add utils/cityClock.ts __tests__/utils/cityClock.test.ts
git commit -m "feat(playback): city-by-city clock and camera (pure)"
```

---

### Task 5: App — leg modes hook and offline cache

**Files:**
- Create: `hooks/useLegModes.ts`
- Modify: `utils/offlineCache.ts:15` (`TRIP_DETAILS` gains `'legModes'`)
- Test: `__tests__/utils/offlineCache.test.ts` (add one case)

**Interfaces:**
- Consumes: `db` from `@/services/firebase`.
- Produces: `export function useLegModes(tripId: string, enabled: boolean): unknown` (the stored `modes` array, or `null`; Task 3's `legModeAt` makes it safe).

- [ ] **Step 1: Write the failing test**

Add to `__tests__/utils/offlineCache.test.ts`, inside its existing `describe('shouldPersistQuery', …)` (or at the end of the file in a new describe if that block is named differently):

```ts
it('keeps an offline trip’s leg modes', () => {
  expect(shouldPersistQuery(['legModes', 't1'], true, new Set(['t1']), 'u1')).toBe(true);
  expect(shouldPersistQuery(['legModes', 't2'], true, new Set(['t1']), 'u1')).toBe(false);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/utils/offlineCache.test.ts -t "leg modes"`
Expected: FAIL (`expected true, received false`)

- [ ] **Step 3: Implement**

In `utils/offlineCache.ts`, line 15: `const TRIP_DETAILS = new Set(['trip', 'tripBookings', 'packingItems', 'legModes']);`

```ts
// hooks/useLegModes.ts
import { doc, getDoc } from 'firebase/firestore';
import { useQuery } from '@tanstack/react-query';
import { db } from '@/services/firebase';

/**
 * Each leg's travel mode for the city-by-city playback (`trips/{id}/travel/legModes`, server-written —
 * functions/src/legModes.ts). Unknown until it loads; a missing doc or a refused read is `null`, which draws cars.
 */
export function useLegModes(tripId: string, enabled: boolean): unknown {
  const { data } = useQuery({
    queryKey: ['legModes', tripId],
    enabled: enabled && !!tripId,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const snap = await getDoc(doc(db, 'trips', tripId, 'travel', 'legModes')).catch(() => null);
      return snap?.exists() ? (snap.get('modes') ?? null) : null;
    },
  });
  return data ?? null;
}
```

- [ ] **Step 4: Run tests**

Run: `npx jest __tests__/utils/offlineCache.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add hooks/useLegModes.ts utils/offlineCache.ts __tests__/utils/offlineCache.test.ts
git commit -m "feat(playback): read a trip's leg modes (cached offline with the trip)"
```

---

### Task 6: App — city mode in the trip map

**Files:**
- Create: `components/trip/CityPlaybackCard.tsx`
- Create: `utils/cityPlaybackInput.ts` (pure builders from the map's data → `PlaybackCity[]` and per-city photos)
- Modify: `components/trip/TripMapView.tsx`
- Test: `__tests__/utils/cityPlaybackInput.test.ts`

**Interfaces:**
- Consumes: Tasks 3–5 (`cityPlan`, `cityPhotos`, `photoLimit`, `usesCityPlayback`, `legLine`, `pointAlong`, `openingEyebrow`, `arriveCard`, `circleCard`, `legCard`, `phaseAt`, `cityAt`, `cityClock`, `CLOCK_IDLE`, `cityCamera`, `useLegModes`); in `TripMapView`: `days` (with `id`, `dayNumber`, `destinationIndex`), `tripStops` (`activity.id`, `activity.placeId`, `activity.placeName`, `activity.title`, `activity.order`, `dayId`, `lat`, `lng`), `photosByStop`, the trip's destinations prop (see Step 1).
- Produces:
  - `export function playbackCities(dests: { name: string; countryCode?: string | null; nights?: number | null; lat?: number | null; lng?: number | null }[], days: { id: string; dayNumber: number; destinationIndex?: number | null }[], stops: { dayId: string; lat: number; lng: number }[], countryName: (code: string | null) => string): PlaybackCity[]`
  - `export function photosPerCity(cities: PlaybackCity[], days: { id: string; dayNumber: number }[], stops: { id: string; dayId: string; placeId: string | null; name: string; order: number }[], photosByStop: Record<string, { url: string; rating?: number | null }[]>, limit: number): PlannedPhoto[][]`

- [ ] **Step 1: Find the trip's destinations in `TripMapView`**

Run: `grep -n "destinations\|additionalDestinations\|dayCities" components/trip/TripMapView.tsx | head -20` and `grep -n "<TripMapView" -A25 app/trip/\[id\].tsx | head -40`.

Expected: `TripMapView` receives the trip's cities (or `dayCities: Record<dayId, string>`). If it does **not** receive an array of destinations with `lat`/`lng`/`nights`/`countryCode`, add a prop `cities?: { name: string; countryCode?: string | null; nights?: number | null; lat?: number | null; lng?: number | null }[]` and pass `[trip.destination, ...(trip.additionalDestinations ?? [])]` from `app/trip/[id].tsx`. Ledger the exact prop used.

- [ ] **Step 2: Write the failing tests for the pure builders**

```ts
// __tests__/utils/cityPlaybackInput.test.ts
import { playbackCities, photosPerCity } from '@/utils/cityPlaybackInput';

const dests = [
  { name: 'Prague', countryCode: 'CZ', nights: 2, lat: 50.08, lng: 14.43 },
  { name: 'Vienna', countryCode: 'AT', nights: 1, lat: 48.21, lng: 16.37 },
  { name: 'Prague', countryCode: 'CZ', nights: 1, lat: 50.08, lng: 14.43 },
];
const days = [
  { id: 'd1', dayNumber: 1, destinationIndex: 0 }, { id: 'd2', dayNumber: 2, destinationIndex: 0 },
  { id: 'd3', dayNumber: 3, destinationIndex: 1 }, { id: 'd4', dayNumber: 4, destinationIndex: 2 }, { id: 'd5', dayNumber: 5, destinationIndex: 2 },
];
const stops = [
  { id: 's1', dayId: 'd1', placeId: 'p1', name: 'Old Town', order: 0, lat: 50.087, lng: 14.42 },
  { id: 's3', dayId: 'd3', placeId: 'p3', name: 'Belvedere', order: 0, lat: 48.19, lng: 16.38 },
  { id: 's4', dayId: 'd4', placeId: 'p4', name: 'Castle', order: 0, lat: 50.09, lng: 14.40 },
];
const countryName = (c: string | null) => ({ CZ: 'Czechia', AT: 'Austria' } as Record<string, string>)[c ?? ''] ?? '';

describe('playbackCities', () => {
  it('one entry per visit, in route order, with its own days and placed-stop count', () => {
    const out = playbackCities(dests, days, stops, countryName);
    expect(out.map((c) => [c.name, c.dayIds, c.placeCount])).toEqual([
      ['Prague', ['d1', 'd2'], 1], ['Vienna', ['d3'], 1], ['Prague', ['d4', 'd5'], 1],
    ]);
    expect(out[0].country).toBe('Czechia');
  });
  it('a city with no position uses the average of its stops', () => {
    const out = playbackCities([{ ...dests[0], lat: null, lng: null }, dests[1]], days.slice(0, 3), stops, countryName);
    expect(out[0].lat).toBeCloseTo(50.087);
  });
  it('a city with no position and no stops is dropped', () => {
    const out = playbackCities([{ name: 'Nowhere', countryCode: null, nights: 1, lat: null, lng: null }, dests[1]], [{ id: 'd3', dayNumber: 1, destinationIndex: 1 }], stops, countryName);
    expect(out.map((c) => c.name)).toEqual(['Vienna']);
    expect(out[0].index).toBe(0);
  });
});

describe('photosPerCity', () => {
  it('same city twice: each visit gets only its own days’ photos', () => {
    const cities = playbackCities(dests, days, stops, countryName);
    const photos = { s1: [{ url: 'old.jpg', rating: 5 }], s4: [{ url: 'castle.jpg', rating: 4 }], s3: [] };
    const out = photosPerCity(cities, days, stops, photos, 5);
    expect(out.map((ps) => ps.map((p) => p.url))).toEqual([['old.jpg'], [], ['castle.jpg']]);
  });
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx jest __tests__/utils/cityPlaybackInput.test.ts`
Expected: FAIL, "Cannot find module '@/utils/cityPlaybackInput'"

- [ ] **Step 4: Implement the builders**

```ts
// utils/cityPlaybackInput.ts
import { cityPhotos, type CityStopPhoto, type PlannedPhoto, type PlaybackCity } from '@/utils/cityPlayback';

type Dest = { name: string; countryCode?: string | null; nights?: number | null; lat?: number | null; lng?: number | null };
type Day = { id: string; dayNumber: number; destinationIndex?: number | null };

/** The trip's cities as playback steps: each visit is its own step (Prague → Vienna → Prague is three), with its own days. */
export function playbackCities(dests: Dest[], days: Day[], stops: { dayId: string; lat: number; lng: number }[], countryName: (code: string | null) => string): PlaybackCity[] {
  const out: PlaybackCity[] = [];
  dests.forEach((d, i) => {
    const dayIds = days.filter((x) => (x.destinationIndex ?? 0) === i).sort((a, b) => a.dayNumber - b.dayNumber).map((x) => x.id);
    const own = stops.filter((s) => dayIds.includes(s.dayId));
    const lat = typeof d.lat === 'number' ? d.lat : own.length ? own.reduce((n, s) => n + s.lat, 0) / own.length : null;
    const lng = typeof d.lng === 'number' ? d.lng : own.length ? own.reduce((n, s) => n + s.lng, 0) / own.length : null;
    if (lat == null || lng == null) return;
    out.push({ index: out.length, name: d.name, country: countryName(d.countryCode ?? null), countryCode: d.countryCode ?? null, nights: d.nights ?? null, lat, lng, dayIds, placeCount: own.length });
  });
  return out;
}

export function photosPerCity(
  cities: PlaybackCity[], days: { id: string; dayNumber: number }[],
  stops: { id: string; dayId: string; placeId: string | null; name: string; order: number }[],
  photosByStop: Record<string, { url: string; rating?: number | null }[]>, limit: number,
): PlannedPhoto[][] {
  return cities.map((city) => {
    const list: CityStopPhoto[] = [];
    for (const s of stops) {
      const dayIndex = city.dayIds.indexOf(s.dayId);
      if (dayIndex < 0) continue;
      for (const ph of photosByStop[s.id] ?? []) {
        list.push({ stopId: s.id, dayIndex, order: s.order, placeKey: s.placeId || s.id, placeName: s.name, rating: ph.rating ?? null, url: ph.url });
      }
    }
    return cityPhotos(list, limit);
  });
}
```

Run: `npx jest __tests__/utils/cityPlaybackInput.test.ts`
Expected: PASS

- [ ] **Step 5: The card component**

```tsx
// components/trip/CityPlaybackCard.tsx
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Airplane, Boat, Bus, Car, Train, type Icon } from 'phosphor-react-native';
import { SPRING } from '@/constants/motion';
import { FontWeight } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';
import type { LegMode, Phase } from '@/utils/cityPlayback';

export const LEG_ICONS: Record<LegMode, Icon> = { plane: Airplane, train: Train, bus: Bus, ferry: Boat, car: Car };

/**
 * City-by-city playback's caption and print, over the always-dark trip map (spec 2026-12-09): the arrive / circle /
 * leg card, and the current photo as a framed print with its place's name. Springs in on each phase.
 */
export function CityPlaybackCard({ phase, card, bottom }: { phase: Phase; card: string; bottom: number }) {
  const pop = useRef(new Animated.Value(0)).current;
  const key = `${phase.kind}:${phase.at}`;
  useEffect(() => {
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, ...SPRING }).start();
  }, [key, pop]); // eslint-disable-line react-hooks/exhaustive-deps -- once per phase
  const photo = phase.kind === 'photo' ? phase.photo : null;
  const LegIcon = phase.kind === 'leg' ? LEG_ICONS[phase.mode] : null;
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });
  return (
    <View pointerEvents="none" style={[styles.wrap, { bottom }]}>
      {photo ? (
        <Animated.View style={[styles.print, { opacity: pop, transform: [{ scale }] }]}>
          <Image source={{ uri: photo.url }} style={styles.photo} contentFit="cover" cachePolicy="disk" />
          <Text style={styles.place} numberOfLines={1}>{photo.place}</Text>
        </Animated.View>
      ) : null}
      {card ? (
        <Animated.View style={[styles.card, { opacity: pop }]}>
          {LegIcon ? <LegIcon size={16} color="#F5F3F9" weight="duotone" /> : null}
          <Text style={styles.cardText} numberOfLines={1} accessibilityLiveRegion="polite">{card}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 20, right: 20, alignItems: 'center', gap: Spacing['3'] },
  print: { backgroundColor: '#F5F3F9', padding: 8, paddingBottom: 10, borderRadius: 6, transform: [{ rotate: '-2deg' }] },
  photo: { width: 220, height: 220, borderRadius: 2 },
  place: { marginTop: 8, color: '#1F1C19', fontSize: 13, fontWeight: FontWeight.medium, maxWidth: 220 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(11,10,18,0.78)', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999 },
  cardText: { color: '#F5F3F9', fontSize: 12, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
});
```

(`TripMapView` is an always-dark screen, so fixed dark-palette hex values are allowed here, as in `FilmOverlay`.)

- [ ] **Step 6: Wire city mode into `TripMapView`**

All edits in `components/trip/TripMapView.tsx`.

**(a) Imports**, beside the existing playback imports:

```ts
import { CityPlaybackCard, LEG_ICONS } from '@/components/trip/CityPlaybackCard';
import { arriveCard, circleCard, cityAt, cityPlan, legCard, legLine, openingEyebrow as cityEyebrow, phaseAt, photoLimit, pointAlong, usesCityPlayback } from '@/utils/cityPlayback';
import { CLOCK_IDLE, cityCamera, cityClock } from '@/utils/cityClock';
import { photosPerCity, playbackCities } from '@/utils/cityPlaybackInput';
import { useLegModes } from '@/hooks/useLegModes';
```

**(b) State and plan**, right after `const directorPlan = useMemo(...)` (line ~462). Use the destinations from Step 1 as `cityDests`, and a `countryName` helper:
- Use the app's existing country-name lookup if `grep -rn "countryName\|COUNTRY_INFO" constants utils | head` finds one; `constants/countryInfo.ts` has names.
- Otherwise use `(code) => code ?? ''`, and ledger a Ruling.

```ts
  // City-by-city playback (spec 2026-12-09): a trip with two or more cities plays city by city instead of stop by stop.
  const playCities = useMemo(
    () => playbackCities(cityDests ?? [], days, tripStops.map((st) => ({ dayId: st.dayId, lat: st.lat, lng: st.lng })), countryName),
    [cityDests, days, tripStops],
  );
  const cityMode = usesCityPlayback(playCities.length) && !actualMode;
  const legModesDoc = useLegModes(tripId, cityMode);
  const [clock, clockDispatch] = useReducer(cityClock, CLOCK_IDLE);
  const cityActive = clock.status === 'playing' || clock.status === 'paused';
  const cityPhotosPlanned = useMemo(() => photosPerCity(
    playCities, days,
    tripStops.map((st) => ({ id: st.activity.id, dayId: st.dayId, placeId: st.activity.placeId || null, name: st.activity.placeName || st.activity.title, order: st.activity.order ?? 0 })),
    // Video: only on trips you're on (same rule as filmPhotos).
    filming && !canEdit ? {} : photosByStop,
    photoLimit(filming, playCities.length),
  ), [playCities, days, tripStops, photosByStop, filming, canEdit]);
  const cityPlanned = useMemo(() => cityPlan(playCities, legModesDoc, cityPhotosPlanned, filming), [playCities, legModesDoc, cityPhotosPlanned, filming]);
  const cityLegLines = useMemo(
    () => playCities.slice(1).map((to, i) => legLine(playCities[i], to, (cityPlanned.phases.find((p) => p.kind === 'leg' && p.from === i) as { mode: never } | undefined)?.mode ?? 'car')),
    [playCities, cityPlanned],
  );
  const cityNow = cityMode ? phaseAt(cityPlanned, clock.ms) : null;
```

Add `useReducer` to the React import if it isn't there.

**(c) Photos load for city mode too:** change `enabled: flying || film !== 'idle',` in the `useStopPhotos` call to `enabled: flying || cityActive || film !== 'idle',`.
- If `cityActive` is declared after that call, move the `useReducer` line for `clock` above the `useStopPhotos` call.

**(d) `flying` covers city mode:** right after (b), add:

```ts
  const playing = flying || cityActive;
```

Then replace `flying` with `playing` in exactly these places, which hide chrome or show the controls during playback:
- the `basemapConfig_` memo;
- the condition that renders the flyover controls block (`{flying ? (` around the `styles.flyControls` view, found with `grep -n "flyControls" components/trip/TripMapView.tsx`);
- the `!flying` guards on the ungrounded panels.

Do not change `flying` inside the flyover reducer effects.

**(e) The clock loop**, beside the flyover's tick effect:

```ts
  useEffect(() => {
    if (clock.status !== 'playing') return;
    let frame = 0;
    let last = Date.now();
    const loop = () => {
      const now = Date.now();
      if (now - last >= 33) {
        clockDispatch({ type: 'tick', dt: Math.min(100, now - last), totalMs: cityPlanned.totalMs });
        last = now;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [clock.status, cityPlanned.totalMs]);
```

**(f) The camera:** sent at most every 250 ms, as a short linear move to where the plan says it should be. Pure `cityCamera` guarantees pause and seek never jump.

```ts
  const lastCitySend = useRef(0);
  useEffect(() => {
    if (!cityMode || clock.status !== 'playing') return;
    const now = Date.now();
    if (now - lastCitySend.current < 250) return;
    lastCitySend.current = now;
    const cam = cityCamera(cityPlanned, playCities, cityLegLines, clock.ms + 250);
    cameraRef.current?.setCamera({ centerCoordinate: cam.center, zoomLevel: cam.zoom, pitch: cam.pitch, heading: cam.bearing, animationDuration: 250, animationMode: 'linearTo' });
  }, [cityMode, clock.status, clock.ms, cityPlanned, playCities, cityLegLines, cameraRef]);
```

**(g) Play / pause / stop / pills / film start:** route to the city clock in city mode.
- In `handlePlay`, before the final `dispatch(...)`:
  ```ts
  if (cityMode) { clockDispatch(clock.status === 'playing' ? { type: 'pause' } : { type: 'play' }); return; }
  ```
  and add `cityMode, clock.status` to its deps.
- In `handleStopFlyover`: add `clockDispatch({ type: 'stop' });` next to `dispatch({ type: 'stop' })`.
- In `finishFilm`: add `clockDispatch({ type: 'stop' });` next to `dispatch({ type: 'stop' })`.
- In `recordVideo`, both places that call `dispatch({ type: 'play', timing: tickTimingRef.current });`: replace with `startPlaybackRef.current();` and define, above `recordVideo`:

```ts
  const startPlaybackRef = useRef(() => {});
  startPlaybackRef.current = () => (cityMode ? clockDispatch({ type: 'play' }) : dispatch({ type: 'play', timing: tickTimingRef.current }));
```

- The "flyover finished" film effect: change its condition to `if (film !== 'flying' || (cityMode ? clock.status !== 'done' : flyover.status !== 'done')) return;` and add `cityMode, clock.status` to its deps.
- Also: `canFly` gates recording (`canRecord`). Change `const canRecord = recorderAvailable && canFly && placedStopCount >= 2;` to `const canRecord = recorderAvailable && (canFly || cityMode) && placedStopCount >= 2;`.

**(h) Controls:** in the controls block (the `styles.flyControls` view):
- The play button's `accessibilityLabel` and icon read `(cityMode ? clock.status : flyover.status) === 'playing'`.
- Replace the day-chip `ScrollView`'s children with city chips when `cityMode`:

```tsx
              {cityMode ? playCities.map((c, i) => {
                const active = i === cityAt(cityPlanned, clock.ms);
                return (
                  <TouchableOpacity
                    key={`${c.name}-${i}`}
                    onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); clockDispatch({ type: 'seek', ms: cityPlanned.cityStarts[i] }); }}
                    style={[styles.dayChip, { borderColor: palette.days[i % palette.days.length] }, active && { backgroundColor: palette.days[i % palette.days.length] }]}
                    accessibilityLabel={`Jump to ${c.name}`}
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.dayChipText, { color: active ? '#0B0A12' : colors.text.primary }]}>{c.name}</Text>
                  </TouchableOpacity>
                );
              }) : flightPaths.map((d, i) => { /* existing day chips, unchanged */ })}
```

(Keep the existing day-chip JSX inside the `: flightPaths.map(...)` branch exactly as it is.)

**(i) The legs and the moving icon** inside the `MapView`:
- Hide the day routes while in city mode: add `cityMode && cityActive` to whatever hides `routesCollection`. Simplest: render the existing routes `ShapeSource` only when `!(cityMode && cityActive)`.
- Then add, after it:

```tsx
          {cityMode && cityActive ? (
            <>
              <Mapbox.ShapeSource id="city-legs" shape={{
                type: 'FeatureCollection',
                features: cityLegLines.map((coords, i) => ({ type: 'Feature', properties: { i, shown: cityNow && (cityNow.phase.kind === 'leg' ? i <= cityNow.phase.from : cityAt(cityPlanned, clock.ms) > i) ? 1 : 0, color: palette.days[i % palette.days.length] }, geometry: { type: 'LineString', coordinates: coords } })),
              }}>
                <Mapbox.LineLayer id="city-legs-line" style={{ lineColor: ['get', 'color'], lineWidth: 4, lineOpacity: ['get', 'shown'], lineEmissiveStrength: 1, lineCap: 'round', lineJoin: 'round' }} />
              </Mapbox.ShapeSource>
              {cityNow?.phase.kind === 'leg' ? (() => {
                const ph = cityNow.phase;
                const Icon = LEG_ICONS[ph.mode];
                return (
                  <Mapbox.MarkerView coordinate={pointAlong(cityLegLines[ph.from], cityNow.t)} allowOverlap>
                    <View style={[styles.legIcon, { backgroundColor: palette.days[ph.from % palette.days.length] }]}>
                      <Icon size={18} color="#0B0A12" weight="fill" />
                    </View>
                  </Mapbox.MarkerView>
                );
              })() : null}
            </>
          ) : null}
```

- Match the import name the file already uses for Mapbox (`Mapbox.` vs named imports like `ShapeSource`), found with `grep -n "ShapeSource" components/trip/TripMapView.tsx | head -3`.
- Add to the module-level styles: `legIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F5F3F9' },`.

**(j) Card and print:**
- **Playback:** when `cityMode && cityActive && !filming && cityNow`, render `<CityPlaybackCard phase={cityNow.phase} card={cityCardText} bottom={insets.bottom + 96} />` just above the controls block.
- **Film:** pass the city card and print into the existing `FilmOverlay`:
  - `eyebrow={cityMode ? cityEyebrow(playCities, days.length) : openingEyebrow(tripStartDate, tripEndDate, days.length)}`;
  - `caption={cityMode ? cityCardText : filmCaption}`;
  - `photo={cityMode ? (cityNow?.phase.kind === 'photo' ? { uri: cityNow.phase.photo.url, place: cityNow.phase.photo.place } : null) : filmPhoto}`.

Define `cityCardText` after (b):

```ts
  const cityCardText = !cityNow ? '' : (() => {
    const ph = cityNow.phase;
    if (ph.kind === 'opening') return cityEyebrow(playCities, days.length);
    if (ph.kind === 'arrive' || ph.kind === 'photo') return arriveCard(playCities[ph.city], ph.city === playCities.length - 1);
    if (ph.kind === 'circle') return circleCard(playCities[ph.city]);
    if (ph.kind === 'leg') return legCard(ph.mode, playCities[ph.to], ph.km);
    return '';
  })();
```

**(k) Film photo preloading:**
- In `recordVideo`, the prefetch line builds `urls` from `filmPhotos`. In city mode, prefetch the planned prints instead:
  ```ts
  const urls = cityMode
    ? cityPhotosPlanned.flat().map((p) => p.url)
    : [...filmPhotos].map((id) => photosByStop[id]?.[0]?.url).filter((u): u is string => !!u);
  ```
  Add `cityMode, cityPhotosPlanned` to its deps.
- **Playback (not film):** prefetch the next city's prints when a city's arrive phase starts:

```ts
  useEffect(() => {
    if (!cityMode || !cityActive || cityNow?.phase.kind !== 'arrive') return;
    const next = cityPhotosPlanned[cityNow.phase.city + 1] ?? [];
    [...(cityPhotosPlanned[cityNow.phase.city] ?? []), ...next].forEach((p) => { Image.prefetch(p.url).catch(() => false); });
  }, [cityMode, cityActive, cityNow?.phase.kind === 'arrive' ? cityNow.phase.city : -1]); // eslint-disable-line react-hooks/exhaustive-deps -- once per city
```

- [ ] **Step 7: Type-check, lint, full suite**

Run: `npx tsc --noEmit -p . 2>&1 | tail -20`
Expected: no new errors in the touched files (compare against `git stash`-free baseline: errors listed must not mention `TripMapView`, `CityPlaybackCard`, `cityPlayback`, `cityClock`, `cityPlaybackInput`, `useLegModes`).

Run: `npm run lint 2>&1 | tail -15`
Expected: no new errors in the touched files.

Run: `npx jest 2>&1 | tail -5`
Expected: all suites pass.

- [ ] **Step 8: Commit**

```bash
git add components/trip/CityPlaybackCard.tsx components/trip/TripMapView.tsx utils/cityPlaybackInput.ts __tests__/utils/cityPlaybackInput.test.ts app/trip/\[id\].tsx
git commit -m "feat(playback): multi-city trips play city by city — photos per city, legs by how they travelled"
```

---

### Task 7: Docs and privacy policy

**Files:**
- Modify: `CLAUDE.md` (a bullet under Utils, beside "Flyover director")
- Modify: `hosting/privacy.html` (one sentence)

- [ ] **Step 1: CLAUDE.md bullet**

Add after the **Flyover director** bullet:

```markdown
- **City-by-city playback** (spec `docs/superpowers/specs/2026-12-09-city-by-city-playback-design.md`; pure `utils/cityPlayback.ts`, `utils/cityClock.ts`, `utils/cityPlaybackInput.ts`; `components/trip/CityPlaybackCard`; `hooks/useLegModes`) — trips with **≥ 2 cities** play city by city instead of the flyover director: opening (whole route, `N CITIES · M COUNTRIES · D DAYS`) → each city (fly in, up to 5 photos at 2.5 s ranked by review rating, one per place, round-robin across its days — or a 4 s circle with "{City} · n nights · k places") → the leg to the next city (4–6 s by distance) drawn by **how they travelled** → end. Film: 3 photos at 2 s, 3 s legs. Each visit of a city is its own step. Leg modes come from the members' bookings linked to the trip, decided on the server (pure `functions/src/legModes.ts`, `legModeFunctions.ts`: a pass to an airport ≤ 100 km from the next city on its arrival day = plane; a reservation with `transitMode` and a matching `placeCity` = train/bus/ferry; priority plane > train > ferry > bus; else car) and stored as **modes only** in `trips/{id}/travel/legModes` (readable like the trip, server-written; recomputed on booking writes and trip city/night/date/member changes). Backfill: `node scripts/backfill-leg-modes.mjs [--dry-run] [--trip ID]` (after `cd functions && npm run build`). The clock (`cityClock`) moves only with time, never media, and the camera is a pure function of time (`cityCamera`), so pause/seek never jump
```

- [ ] **Step 2: Privacy policy sentence**

Run: `npx firebase deploy --only firestore:rules --dry-run 2>&1 | tail -5`
Expected: the rules compile ("compiled successfully") and nothing is deployed (a dry run only validates).ity Playback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Multi-city trips play back city by city: zoom into each city, show a 4–5 photo slideshow, then follow the real travel mode (plane / train / bus / ferry / car) to the next city. Single-city trips keep the flyover director.

**Architecture:**
- **Server:**
  - A pure `functions/src/legModes.ts` decides each leg's mode from the members' linked bookings.
  - `legModeFunctions.ts` writes only the modes to `trips/{id}/travel/legModes`.
  - It's called from the existing booking-write hook and from a new trip trigger.
- **App:**
  - A pure `utils/cityPlayback.ts` plans the whole playback as timed phases (opening, arrive, photo×n / circle, leg, end) and computes each phase's camera.
  - A pure clock reducer (`utils/cityClock.ts`) runs the plan.
  - `TripMapView` picks city mode when the trip has ≥ 2 cities, draws the legs by mode with a moving icon, and shows prints and cards. Films use the same plan on film timings.

**Tech Stack:** Expo SDK 54 / React Native, `@rnmapbox/maps`, TanStack Query, Firebase Functions v2 + Admin SDK, Jest (pure-function tests only).

**Spec:** `docs/superpowers/specs/2026-12-09-city-by-city-playback-design.md`

## Global Constraints

**When city mode applies:**
- City mode applies to trips with **≥ 2 cities** (destination + `additionalDestinations`); 1 city keeps the flyover director unchanged.
- It is used by both playback and the recorded trip video.

**Timings:**

| Phase | Playback | Film |
|---|---|---|
| Opening | 3000 ms | 3000 ms |
| Arrive | 3000 ms | 2000 ms |
| Photo | 2500 ms each, up to 5 | 2000 ms each, up to 3 |
| Circle (city with no photos) | 4000 ms | 4000 ms |
| Leg | 4000 ms ≤ 200 km → 6000 ms ≥ 800 km, linear between | 3000 ms |
| End | 2000 ms | 2000 ms |

- With **> 12 cities**, playback also uses 3 photos a city.

**Copy (sentence case except eyebrows/cards, which are uppercase):**
- Opening eyebrow: `"{N} CITIES · {M} COUNTRIES · {D} DAYS"`; drop `" · {M} COUNTRIES"` when M = 1.
- Arrive card: `"{CITY} · {COUNTRY} · {n} NIGHT(S)"`; the last city: `"{CITY} · {COUNTRY}"`.
- Circle card: `"{City} · {n} nights · {k} places"`.
- Leg card: `"By {train|plane|bus|ferry|car} to {City} · {km} km"`, with km = straight-line distance rounded to 10.

**Photos:**
- Viewer-visible only: members' review photos plus journal photos (`useStopPhotos`).
- Order: highest rating first, unrated last, then earlier day, then stop order.
- At most one per place on the first pass, round-robin across the city's days; second pass only if short.

**Leg modes:**
- Stored at `trips/{tripId}/travel/legModes` = `{ modes: (mode|null)[], updatedAtMs }`, with length = cities − 1.
- Only the modes are stored: no times, codes, seats, stations or owners.
- Rules: readable by whoever can read the trip; **no client writes**.
- Not on the trip doc; written only when `modes` changes; deleted with the trip.
- Mode values: `'plane' | 'train' | 'bus' | 'ferry'`; `null` = car.
- Priority when several match: the one matching the city wins, then plane > train > ferry > bus.
- Airport match within 100 km. Booking must depart on the arrival day of city i+1 and be linked to the trip (`tripId`).

**App rules (CLAUDE.md, repeated here):**
- No emoji; Phosphor icons only.
- `useTheme()` colours, except in `TripMapView` (always-dark, allowed).
- `StyleSheet.create` module-level; theme colours inline.
- `useCallback` for handlers passed to children.
- `@/` imports.
- No `onSnapshot`.
- Haptics: Light on nav/select.
- Touch targets ≥ 44 pt and `accessibilityLabel` on icon buttons.

**Server rules:**
- Deploy only changed functions.
- Never print secrets.
- Server deploys, the backfill run, OTA/store releases and merges only on the owner's explicit OK.

## Review Focus

1. **A booking linked to the trip but departing the day before arrival** (overnight train / red-eye) must not be matched. Legs stay car, the playback still works. Pinned in Task 1 (`wrong day` test).
2. **Same city visited twice** (Prague → Vienna → Prague) gives two separate city steps, each with photos only from its own days. Pinned in Task 3 (`cityPhotos same city twice`).
3. **A photo URL that never loads** (offline, deleted file) must not stall or freeze the clock. Prints are optional per phase and the clock never waits for them. Pinned in Task 4 (`clock ignores media`): the reducer has no media input.
4. **Pausing mid-leg and resuming** keeps the camera and the icon at the same point, with no jump to the next city. Pinned in Task 4 (`camera at a paused leg position`).
5. **A trip whose travel doc is missing or has the wrong length** (cities added after the backfill) draws extra legs as car instead of crashing. Pinned in Task 3 (`legModeAt out of range`).

---

### Task 1: Server — pure leg-mode decision

**Files:**
- Create: `functions/src/legModes.ts`
- Test: `__tests__/functions/legModes.test.ts`

**Interfaces:**
- Consumes: `foldName` from `functions/src/bookingMatch.ts`; `airportInfo(iata)` from `functions/src/airportInfo.ts` (returns `{lat,lng,country}|null`); `bookingDate(kind, b)` and `tripStartDay(trip)` from `functions/src/bookingStops.ts`.
- Produces:
  - `export type LegMode = 'plane' | 'train' | 'bus' | 'ferry'`
  - `export interface LegCity { name: string; lat: number | null; lng: number | null; nights: number | null }`
  - `export interface LegBooking { kind: 'boarding_pass' | 'reservation'; data: Record<string, any> }`
  - `export function tripCities(trip: Record<string, any>): LegCity[]`
  - `export function cityNights(cities: LegCity[], dayCities: number[]): number[]`
  - `export function arrivalDays(start: string | null, nights: number[]): (string | null)[]` (index i = arrival day of city i; index 0 = start)
  - `export function legModes(cities: LegCity[], nights: number[], start: string | null, bookings: LegBooking[]): (LegMode | null)[]`
  - `export function legInputsChanged(before?: Record<string, any>, after?: Record<string, any>): boolean`
  - `export const sameModes = (a: unknown, b: (LegMode|null)[]) => boolean`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/functions/legModes.test.ts
import { tripCities, cityNights, arrivalDays, legModes, legInputsChanged, sameModes, type LegCity, type LegBooking } from '../../functions/src/legModes';

const city = (name: string, lat: number, lng: number, nights: number | null = 2): LegCity => ({ name, lat, lng, nights });
const PRG = city('Prague', 50.08, 14.43, 3);
const BUD = city('Budapest', 47.5, 19.04, 3);
const VIE = city('Vienna', 48.21, 16.37, 2);
const rail = (checkIn: string, placeCity: string, transitMode = 'train'): LegBooking => ({ kind: 'reservation', data: { checkIn, placeCity, transitMode, type: 'activity' } });
const flight = (localDate: string, destination: string): LegBooking => ({ kind: 'boarding_pass', data: { localDate, destination, departureTime: `${localDate}T09:00:00Z` } });

describe('tripCities', () => {
  it('reads destination then additionalDestinations', () => {
    const t = { destination: { name: 'Prague', lat: 50, lng: 14, nights: 3 }, additionalDestinations: [{ name: 'Budapest', lat: 47, lng: 19 }] };
    expect(tripCities(t)).toEqual([{ name: 'Prague', lat: 50, lng: 14, nights: 3 }, { name: 'Budapest', lat: 47, lng: 19, nights: null }]);
  });
});

describe('cityNights', () => {
  it('uses saved nights when every city has them', () => {
    expect(cityNights([PRG, BUD, VIE], [])).toEqual([3, 3, 2]);
  });
  it('falls back to days per city (last city minus its departure day)', () => {
    const cs = [city('A', 0, 0, null), city('B', 0, 1, null)];
    expect(cityNights(cs, [0, 0, 1, 1, 1])).toEqual([2, 2]);
  });
});

describe('arrivalDays', () => {
  it('start + nights before each city', () => {
    expect(arrivalDays('2026-11-18', [3, 3, 2])).toEqual(['2026-11-18', '2026-11-21', '2026-11-24']);
  });
  it('undated trip → all null', () => {
    expect(arrivalDays(null, [3, 3])).toEqual([null, null]);
  });
});

describe('legModes', () => {
  const cities = [PRG, BUD, VIE];
  const nights = [3, 3, 2];
  const start = '2026-11-18';
  it('length is cities − 1', () => {
    expect(legModes(cities, nights, start, [])).toEqual([null, null]);
  });
  it('a train ticket on the arrival day to the next city', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest')])).toEqual(['train', null]);
  });
  it('bus and ferry modes', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest', 'bus'), rail('2026-11-24', 'Wien', 'ferry')])).toEqual(['bus', 'ferry']);
  });
  it('city aliases (Wien = Vienna)', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-24', 'Wien')])).toEqual([null, 'train']);
  });
  it('wrong day is ignored (an overnight train booked the night before)', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-20', 'Budapest')])).toEqual([null, null]);
  });
  it('a flight whose destination airport is within 100 km', () => {
    expect(legModes(cities, nights, start, [flight('2026-11-21', 'BUD')])).toEqual(['plane', null]);
  });
  it('a flight to an airport beyond 100 km is not this leg', () => {
    expect(legModes(cities, nights, start, [flight('2026-11-21', 'CDG')])).toEqual([null, null]);
  });
  it('a reservation without transitMode (a hotel) never counts', () => {
    const hotel: LegBooking = { kind: 'reservation', data: { checkIn: '2026-11-21', placeCity: 'Budapest', type: 'hotel' } };
    expect(legModes(cities, nights, start, [hotel])).toEqual([null, null]);
  });
  it('priority: plane > train > ferry > bus when several match', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest', 'bus'), rail('2026-11-21', 'Budapest'), flight('2026-11-21', 'BUD')])).toEqual(['plane', null]);
  });
  it('undated trip → all null', () => {
    expect(legModes(cities, nights, null, [rail('2026-11-21', 'Budapest')])).toEqual([null, null]);
  });
  it('single city → empty', () => {
    expect(legModes([PRG], [3], start, [])).toEqual([]);
  });
});

describe('legInputsChanged', () => {
  const t = { startDate: { toMillis: () => 1 }, startDay: '2026-11-18', destination: { name: 'Prague', nights: 3 }, additionalDestinations: [{ name: 'Budapest', nights: 2 }], collaborators: [] };
  it('created / deleted', () => {
    expect(legInputsChanged(undefined, t)).toBe(true);
    expect(legInputsChanged(t, undefined)).toBe(true);
  });
  it('a title change is not an input', () => {
    expect(legInputsChanged(t, { ...t, title: 'x' })).toBe(false);
  });
  it('nights, cities, start or members are inputs', () => {
    expect(legInputsChanged(t, { ...t, destination: { name: 'Prague', nights: 4 } })).toBe(true);
    expect(legInputsChanged(t, { ...t, startDay: '2026-11-19' })).toBe(true);
    expect(legInputsChanged(t, { ...t, collaborators: ['u2'] })).toBe(true);
  });
});

describe('sameModes', () => {
  it('compares arrays', () => {
    expect(sameModes(['train', null], ['train', null])).toBe(true);
    expect(sameModes(undefined, [])).toBe(false);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest __tests__/functions/legModes.test.ts`
Expected: FAIL, "Cannot find module '../../functions/src/legModes'"

- [ ] **Step 3: Implement**

```ts
// functions/src/legModes.ts
import { foldName } from './bookingMatch';
import { airportInfo } from './airportInfo';
import { bookingDate } from './bookingStops';

/**
 * How the traveller got from each city to the next (spec 2026-12-09-city-by-city-playback-design.md): from the
 * members' bookings linked to the trip. Only the mode is kept — no times, codes, seats or stations — so every viewer
 * of the trip's playback can see it. `null` = no booking found (the app draws a car).
 */
export type LegMode = 'plane' | 'train' | 'bus' | 'ferry';
export interface LegCity { name: string; lat: number | null; lng: number | null; nights: number | null }
export interface LegBooking { kind: 'boarding_pass' | 'reservation'; data: Record<string, any> }

const RANK: Record<LegMode, number> = { plane: 4, train: 3, ferry: 2, bus: 1 };
const AIRPORT_KM = 100;
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function tripCities(trip: Record<string, any>): LegCity[] {
  const one = (d: any): LegCity => ({ name: String(d?.name ?? ''), lat: num(d?.lat), lng: num(d?.lng), nights: num(d?.nights) });
  return [trip.destination, ...((trip.additionalDestinations ?? []) as any[])].filter(Boolean).map(one);
}

export function cityNights(cities: LegCity[], dayCities: number[]): number[] {
  if (cities.every((c) => typeof c.nights === 'number' && c.nights >= 1)) return cities.map((c) => c.nights as number);
  const n = cities.length;
  return cities.map((_, i) => {
    const days = dayCities.filter((c) => c === i).length;
    return Math.max(1, i === n - 1 ? days - 1 : days);
  });
}

function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export function arrivalDays(start: string | null, nights: number[]): (string | null)[] {
  let before = 0;
  return nights.map((n) => {
    const day = start ? addDays(start, before) : null;
    before += n;
    return day;
  });
}

function km(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const r = (x: number) => (x * Math.PI) / 180;
  const h = Math.sin(r(bLat - aLat) / 2) ** 2 + Math.cos(r(aLat)) * Math.cos(r(bLat)) * Math.sin(r(bLng - aLng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

/** The mode a booking gives the leg into `to`, or null when it isn't that leg's booking. */
function modeFor(b: LegBooking, to: LegCity): LegMode | null {
  if (b.kind === 'boarding_pass') {
    const a = typeof b.data.destination === 'string' ? airportInfo(b.data.destination) : null;
    if (!a || to.lat == null || to.lng == null) return null;
    return km(a.lat, a.lng, to.lat, to.lng) <= AIRPORT_KM ? 'plane' : null;
  }
  const mode = b.data.transitMode;
  if (mode !== 'train' && mode !== 'bus' && mode !== 'ferry') return null;
  const place = typeof b.data.placeCity === 'string' ? b.data.placeCity : '';
  return place && foldName(place) === foldName(to.name) ? mode : null;
}

export function legModes(cities: LegCity[], nights: number[], start: string | null, bookings: LegBooking[]): (LegMode | null)[] {
  const arrive = arrivalDays(start, nights);
  return cities.slice(1).map((to, k) => {
    const day = arrive[k + 1];
    if (!day) return null;
    let best: LegMode | null = null;
    for (const b of bookings) {
      if (bookingDate(b.kind, b.data) !== day) continue;
      const m = modeFor(b, to);
      if (m && (!best || RANK[m] > RANK[best])) best = m;
    }
    return best;
  });
}

export function legInputsChanged(before?: Record<string, any>, after?: Record<string, any>): boolean {
  if (!before || !after) return true;
  const ms = (v: any) => (v && typeof v.toMillis === 'function' ? v.toMillis() : null);
  const key = (t: Record<string, any>) => JSON.stringify([
    ms(t.startDate), t.startDay ?? null, t.collaborators ?? [],
    tripCities(t).map((c) => [c.name, c.lat, c.lng, c.nights]),
  ]);
  return key(before) !== key(after);
}

export const sameModes = (a: unknown, b: (LegMode | null)[]) =>
  Array.isArray(a) && a.length === b.length && a.every((x, i) => x === b[i]);
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest __tests__/functions/legModes.test.ts`
Expected: PASS (all tests)

- [ ] **Step 5: Commit**

```bash
git add functions/src/legModes.ts __tests__/functions/legModes.test.ts
git commit -m "feat(playback): decide each leg's travel mode from linked bookings (pure)"
```

---

### Task 2: Server — write the modes (triggers, rules, backfill)

**Files:**
- Create: `functions/src/legModeFunctions.ts`
- Create: `scripts/backfill-leg-modes.mjs`
- Modify: `functions/src/sharedBookingFunctions.ts` (`onBookingWrite`: also sync leg modes for the old and new trip)
- Modify: `functions/src/index.ts` (export the trip trigger)
- Modify: `firestore.rules` (a `travel/{docId}` block beside `routes/{docId}`)
- Modify: `functions/src/deleteAccount.ts` only if it deletes trips' subcollections by name list (check with `grep -n "routes" functions/src/deleteAccount.ts`; if it lists `routes`, add `travel` next to it)

**Interfaces:**
- Consumes: Task 1's `tripCities`, `cityNights`, `legModes`, `legInputsChanged`, `sameModes`, `LegBooking`; `tripStartDay` from `functions/src/bookingStops.ts`.
- Produces:
  - `export async function syncLegModes(tripId: string): Promise<'written' | 'unchanged' | 'deleted' | 'skipped'>`
  - `export const onTripWrittenLegModes` (Cloud Function)

- [ ] **Step 1: Write the wiring**

```ts
// functions/src/legModeFunctions.ts
import * as admin from 'firebase-admin';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { cityNights, legInputsChanged, legModes, sameModes, tripCities, type LegBooking } from './legModes';
import { tripStartDay } from './bookingStops';

const db = admin.firestore();
const docPath = (tripId: string) => `trips/${tripId}/travel/legModes`;

/**
 * Recompute and store a trip's leg modes (only when they changed). A trip with < 2 cities, or a deleted trip,
 * has no travel doc. Bookings: every member's passes and reservations linked to the trip.
 */
export async function syncLegModes(tripId: string): Promise<'written' | 'unchanged' | 'deleted' | 'skipped'> {
  const ref = db.doc(docPath(tripId));
  const trip = (await db.doc(`trips/${tripId}`).get()).data();
  const cities = trip ? tripCities(trip) : [];
  if (!trip || cities.length < 2) {
    const had = (await ref.get()).exists;
    if (had) await ref.delete();
    return had ? 'deleted' : 'skipped';
  }
  const members = new Set<string>([trip.authorUid, ...((trip.collaborators ?? []) as string[])].filter(Boolean));
  const bookings: LegBooking[] = [];
  for (const [kind, col] of [['boarding_pass', 'boarding_passes'], ['reservation', 'reservations']] as const) {
    const snap = await db.collection(col).where('tripId', '==', tripId).get();
    snap.docs.forEach((d) => { if (members.has(d.get('ownerUid'))) bookings.push({ kind, data: d.data() }); });
  }
  const allNumbered = cities.every((c) => typeof c.nights === 'number' && c.nights >= 1);
  const dayCities = allNumbered ? [] : (await db.collection(`trips/${tripId}/days`).orderBy('dayNumber').get())
    .docs.map((d) => (typeof d.get('destinationIndex') === 'number' ? d.get('destinationIndex') : 0));
  const modes = legModes(cities, cityNights(cities, dayCities), tripStartDay(trip), bookings);
  const current = (await ref.get()).data();
  if (sameModes(current?.modes, modes)) return 'unchanged';
  await ref.set({ modes, updatedAtMs: Date.now() });
  return 'written';
}

/** Cities, nights, dates or members changed (or the trip was created / deleted): the legs may have changed. */
export const onTripWrittenLegModes = onDocumentWritten('trips/{tripId}', async (event) => {
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!legInputsChanged(before, after)) return;
  await syncLegModes(event.params.tripId);
});
```

- [ ] **Step 2: Hook into booking writes**

In `functions/src/sharedBookingFunctions.ts`, add the import and extend `onBookingWrite` after `syncBooking(...)`:

```ts
import { syncLegModes } from './legModeFunctions';
```

```ts
  await syncBooking(kind, id, before, after);
  // The trip's leg modes (city-by-city playback) follow its linked bookings — old and new trip on a move.
  const trips = new Set([before?.tripId, after?.tripId].filter((t): t is string => typeof t === 'string' && !!t));
  for (const t of trips) {
    try { await syncLegModes(t); } catch (err) { console.error('[legModes] sync failed', t, err); }
  }
```

In `functions/src/index.ts`, beside the other booking exports:

```ts
export { onTripWrittenLegModes } from './legModeFunctions';
```

- [ ] **Step 3: Rules**

In `firestore.rules`, directly after the `match /routes/{docId} { … }` block (inside `match /trips/{tripId}`), add:

```
      // Each leg's travel mode for the city-by-city playback (functions/src/legModes.ts): only the
      // modes, no booking details, readable by whoever can read the trip. Server-written only.
      match /travel/{docId} {
        function travelTrip() {
          return get(/databases/$(database)/documents/trips/$(tripId));
        }
        allow read: if travelTrip().data.visibility == 'public'
          || isOwner(travelTrip().data.authorUid)
          || (travelTrip().data.visibility == 'followers' && isFollowerOf(travelTrip().data.authorUid))
          || request.auth.uid in travelTrip().data.collaborators;
        allow write: if false;
      }
```

- [ ] **Step 4: Backfill script**

```js
// scripts/backfill-leg-modes.mjs
// Usage: (cd functions && npm run build) && node scripts/backfill-leg-modes.mjs [--dry-run] [--trip ID]
import { createRequire } from 'node:module';
import os from 'node:os';
const require = createRequire(import.meta.url);
const admin = require('../functions/node_modules/firebase-admin');
admin.initializeApp({ credential: admin.credential.cert(require(`${os.homedir()}/.config/supernova/service-account.json`)) });
const { tripCities, cityNights, legModes, sameModes } = require('../functions/lib/legModes.js');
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
  const bookings = [];
  for (const [kind, col] of [['boarding_pass', 'boarding_passes'], ['reservation', 'reservations']]) {
    (await db.collection(col).where('tripId', '==', t.id).get()).docs.forEach((d) => { if (members.has(d.get('ownerUid'))) bookings.push({ kind, data: d.data() }); });
  }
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
```

- [ ] **Step 5: Verify build, rules, and the owner's trip (dry run — reads only)**

Run: `cd functions && npm run build && cd .. && node scripts/backfill-leg-modes.mjs --dry-run --trip NEfkwEO3AmnR56MhqFNs`
Expected: build succeeds, and either a line ending `["train","train","train","train","train","train"]` or a count of 0 if the train tickets aren't linked to the trip. In the second case, record in the ledger which legs were null and why (no `tripId` link, no `transitMode`, different day); that's data, not a code bug.

Run: `npx firebase deploy --only firestore:rules --dry-run 2>&1 | tail -5`
Expected: "rules file firestore.rules compiled successfully" and no deploy (a dry run only validates).

- [ ] **Step 6: Run the whole suite and commit**

Run: `npx jest 2>&1 | tail -5`
Expected: all suites pass.

```bash
git add functions/src/legModeFunctions.ts functions/src/sharedBookingFunctions.ts functions/src/index.ts firestore.rules scripts/backfill-leg-modes.mjs
git commit -m "feat(playback): keep trips' leg modes in travel/legModes (triggers, rules, backfill)"
```

---

### Task 3: App — pure city plan, photos, cards, leg lines

**Files:**
- Create: `utils/cityPlayback.ts`
- Modify: `utils/playback.ts` (`StopPhoto` gains `rating?: number | null`; `stopPhotos` passes a review's rating)
- Modify: `hooks/useStopPhotos.ts` (keep `rating` from the review)
- Test: `__tests__/utils/cityPlayback.test.ts`

**Interfaces:**
- Consumes: `greatCircleArc(a, b, steps)` and `haversineMeters(a, b)` from `utils/tripRoutes.ts`; `StopPhoto` from `utils/playback.ts`.
- Produces (all exported from `utils/cityPlayback.ts`):
  - `export type LegMode = 'plane' | 'train' | 'bus' | 'ferry' | 'car'`
  - `export interface PlaybackCity { index: number; name: string; country: string; countryCode: string | null; nights: number | null; lat: number; lng: number; dayIds: string[]; placeCount: number }`
  - `export interface CityStopPhoto { stopId: string; dayIndex: number; order: number; placeKey: string; placeName: string; rating: number | null; url: string }`
  - `export interface PlannedPhoto { url: string; place: string }`
  - `export type Phase = { kind: 'opening'; at: number; ms: number } | { kind: 'arrive'; city: number; at: number; ms: number } | { kind: 'photo'; city: number; photo: PlannedPhoto; n: number; at: number; ms: number } | { kind: 'circle'; city: number; at: number; ms: number } | { kind: 'leg'; from: number; to: number; mode: LegMode; km: number; at: number; ms: number } | { kind: 'end'; at: number; ms: number }`
  - `export interface CityPlan { phases: Phase[]; totalMs: number; cityStarts: number[] }`
  - `export const usesCityPlayback = (cityCount: number) => cityCount >= 2`
  - `export function legModeAt(modes: unknown, i: number): LegMode`
  - `export function legDurationMs(km: number, film: boolean): number`
  - `export function photoLimit(film: boolean, cityCount: number): number`
  - `export function cityPhotos(photos: CityStopPhoto[], limit: number): PlannedPhoto[]`
  - `export function openingEyebrow(cities: PlaybackCity[], days: number): string`
  - `export function arriveCard(c: PlaybackCity, last: boolean): string`
  - `export function circleCard(c: PlaybackCity): string`
  - `export function legCard(mode: LegMode, to: PlaybackCity, km: number): string`
  - `export function cityPlan(cities: PlaybackCity[], modes: unknown, photosByCity: PlannedPhoto[][], film: boolean): CityPlan`
  - `export function phaseAt(plan: CityPlan, ms: number): { index: number; phase: Phase; t: number }`
  - `export function cityAt(plan: CityPlan, ms: number): number`
  - `export function legLine(from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: LegMode): [number, number][]`
  - `export function pointAlong(line: [number, number][], t: number): [number, number]`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/utils/cityPlayback.test.ts
import {
  usesCityPlayback, legModeAt, legDurationMs, photoLimit, cityPhotos, openingEyebrow, arriveCard, circleCard, legCard,
  cityPlan, phaseAt, cityAt, legLine, pointAlong, type PlaybackCity, type CityStopPhoto,
} from '@/utils/cityPlayback';

const c = (index: number, name: string, country: string, nights: number | null, lat: number, lng: number, placeCount = 5): PlaybackCity =>
  ({ index, name, country, countryCode: country.slice(0, 2).toUpperCase(), nights, lat, lng, dayIds: [`d${index}`], placeCount });
const PRG = c(0, 'Prague', 'Czechia', 3, 50.08, 14.43);
const BUD = c(1, 'Budapest', 'Hungary', 3, 47.5, 19.04);
const VIE = c(2, 'Vienna', 'Austria', 2, 48.21, 16.37, 9);
const p = (stopId: string, dayIndex: number, order: number, placeKey: string, rating: number | null, url = `${stopId}.jpg`): CityStopPhoto =>
  ({ stopId, dayIndex, order, placeKey, placeName: placeKey, rating, url });

describe('usesCityPlayback', () => {
  it('two or more cities', () => {
    expect(usesCityPlayback(1)).toBe(false);
    expect(usesCityPlayback(2)).toBe(true);
  });
});

describe('legModeAt', () => {
  it('reads a stored mode', () => expect(legModeAt(['train', 'plane'], 1)).toBe('plane'));
  it('null, unknown or out of range → car', () => {
    expect(legModeAt(['train', null], 1)).toBe('car');
    expect(legModeAt(['rocket'], 0)).toBe('car');
    expect(legModeAt(['train'], 3)).toBe('car');
    expect(legModeAt(undefined, 0)).toBe('car');
  });
});

describe('legDurationMs', () => {
  it('4 s up to 200 km, 6 s from 800 km, linear between', () => {
    expect(legDurationMs(150, false)).toBe(4000);
    expect(legDurationMs(500, false)).toBe(5000);
    expect(legDurationMs(1200, false)).toBe(6000);
  });
  it('film legs are 3 s', () => expect(legDurationMs(1200, true)).toBe(3000));
});

describe('photoLimit', () => {
  it('5 playback, 3 film, 3 when > 12 cities', () => {
    expect(photoLimit(false, 7)).toBe(5);
    expect(photoLimit(true, 7)).toBe(3);
    expect(photoLimit(false, 13)).toBe(3);
  });
});

describe('cityPhotos', () => {
  it('highest rating first, unrated last', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', null), p('b', 0, 1, 'B', 5), p('c', 0, 2, 'C', 3)], 5);
    expect(out.map((x) => x.place)).toEqual(['B', 'C', 'A']);
  });
  it('one photo per place on the first pass', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5, 'a1.jpg'), p('a', 0, 0, 'A', 5, 'a2.jpg'), p('b', 0, 1, 'B', 4)], 2);
    expect(out.map((x) => x.url)).toEqual(['a1.jpg', 'b.jpg']);
  });
  it('second pass fills up when places run out', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5, 'a1.jpg'), p('a', 0, 0, 'A', 5, 'a2.jpg')], 3);
    expect(out.map((x) => x.url)).toEqual(['a1.jpg', 'a2.jpg']);
  });
  it('round-robin across days', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5), p('b', 0, 1, 'B', 5), p('c', 1, 0, 'C', 4)], 2);
    expect(out.map((x) => x.place)).toEqual(['A', 'C']);
  });
  it('respects the limit and handles none', () => {
    expect(cityPhotos([], 5)).toEqual([]);
    expect(cityPhotos([p('a', 0, 0, 'A', 1), p('b', 0, 1, 'B', 1), p('c', 0, 2, 'C', 1)], 2)).toHaveLength(2);
  });
  it('same city twice: each visit only gets the photos passed for it', () => {
    // The caller groups photos by city *visit* (PlaybackCity.dayIds); this pins that cityPhotos never mixes inputs.
    expect(cityPhotos([p('x', 0, 0, 'X', 5)], 5).map((q) => q.place)).toEqual(['X']);
  });
});

describe('cards', () => {
  it('opening eyebrow with and without countries', () => {
    expect(openingEyebrow([PRG, BUD, VIE], 17)).toBe('3 CITIES · 3 COUNTRIES · 17 DAYS');
    expect(openingEyebrow([VIE, { ...VIE, index: 1, name: 'Salzburg' }], 4)).toBe('2 CITIES · 4 DAYS');
  });
  it('arrive card, last city without nights', () => {
    expect(arriveCard(PRG, false)).toBe('PRAGUE · CZECHIA · 3 NIGHTS');
    expect(arriveCard({ ...PRG, nights: 1 }, false)).toBe('PRAGUE · CZECHIA · 1 NIGHT');
    expect(arriveCard(VIE, true)).toBe('VIENNA · AUSTRIA');
  });
  it('circle card', () => expect(circleCard(VIE)).toBe('Vienna · 2 nights · 9 places'));
  it('leg card rounds km to 10', () => expect(legCard('train', BUD, 443)).toBe('By train to Budapest · 440 km'));
});

describe('cityPlan', () => {
  const photos = [[{ url: 'a', place: 'A' }, { url: 'b', place: 'B' }], [], [{ url: 'c', place: 'C' }]];
  it('phase order: opening, arrive, photos | circle, leg … end', () => {
    const plan = cityPlan([PRG, BUD, VIE], ['train', null], photos, false);
    expect(plan.phases.map((x) => x.kind)).toEqual(['opening', 'arrive', 'photo', 'photo', 'leg', 'arrive', 'circle', 'leg', 'arrive', 'photo', 'end']);
  });
  it('durations and total (playback)', () => {
    const plan = cityPlan([PRG, BUD], ['train'], [[{ url: 'a', place: 'A' }], []], false);
    // 3000 + 3000 + 2500 + leg(~443 km → 4738) + 3000 + 4000 + 2000
    const leg = plan.phases.find((x) => x.kind === 'leg')!;
    expect(leg.ms).toBeGreaterThan(4000);
    expect(leg.ms).toBeLessThan(6000);
    expect(plan.totalMs).toBe(3000 + 3000 + 2500 + leg.ms + 3000 + 4000 + 2000);
  });
  it('film timings', () => {
    const plan = cityPlan([PRG, BUD], ['plane'], [[{ url: 'a', place: 'A' }], []], true);
    expect(plan.phases.filter((x) => x.kind === 'arrive').every((x) => x.ms === 2000)).toBe(true);
    expect(plan.phases.find((x) => x.kind === 'photo')!.ms).toBe(2000);
    expect(plan.phases.find((x) => x.kind === 'leg')!.ms).toBe(3000);
  });
  it('legs carry their mode (missing → car)', () => {
    const plan = cityPlan([PRG, BUD, VIE], ['train'], [[], [], []], false);
    expect(plan.phases.filter((x) => x.kind === 'leg').map((x) => (x as { mode: string }).mode)).toEqual(['train', 'car']);
  });
  it('cityStarts point at each arrive phase', () => {
    const plan = cityPlan([PRG, BUD, VIE], [], photos, false);
    expect(plan.cityStarts).toEqual(plan.phases.filter((x) => x.kind === 'arrive').map((x) => x.at));
  });
});

describe('phaseAt / cityAt', () => {
  const plan = cityPlan([PRG, BUD], ['train'], [[{ url: 'a', place: 'A' }], []], false);
  it('finds the phase and the fraction through it', () => {
    expect(phaseAt(plan, 0).phase.kind).toBe('opening');
    const at = phaseAt(plan, 3000 + 1500);
    expect(at.phase.kind).toBe('arrive');
    expect(at.t).toBeCloseTo(0.5);
    expect(phaseAt(plan, plan.totalMs + 10).phase.kind).toBe('end');
  });
  it('cityAt is the latest city whose arrive has started', () => {
    expect(cityAt(plan, 0)).toBe(0);
    expect(cityAt(plan, plan.cityStarts[1] + 1)).toBe(1);
  });
});

describe('legLine / pointAlong', () => {
  it('starts and ends at the cities', () => {
    for (const mode of ['train', 'plane', 'car'] as const) {
      const line = legLine(PRG, BUD, mode);
      expect(line[0]).toEqual([PRG.lng, PRG.lat]);
      expect(line[line.length - 1]).toEqual([BUD.lng, BUD.lat]);
    }
  });
  it('pointAlong ends', () => {
    const line = legLine(PRG, BUD, 'train');
    expect(pointAlong(line, 0)).toEqual(line[0]);
    expect(pointAlong(line, 1)).toEqual(line[line.length - 1]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest __tests__/utils/cityPlayback.test.ts`
Expected: FAIL, "Cannot find module '@/utils/cityPlayback'"

- [ ] **Step 3: Implement `utils/cityPlayback.ts`**

```ts
// utils/cityPlayback.ts
import { greatCircleArc, haversineMeters } from '@/utils/tripRoutes';

/**
 * City-by-city playback (spec docs/superpowers/specs/2026-12-09-city-by-city-playback-design.md): a multi-city trip
 * plays as opening → per city (arrive, photos or a circle) → the leg to the next city by how they travelled → end.
 * Everything here is pure: TripMapView runs the clock (utils/cityClock) and moves the camera from these phases.
 */
export type LegMode = 'plane' | 'train' | 'bus' | 'ferry' | 'car';
export interface PlaybackCity { index: number; name: string; country: string; countryCode: string | null; nights: number | null; lat: number; lng: number; dayIds: string[]; placeCount: number }
export interface CityStopPhoto { stopId: string; dayIndex: number; order: number; placeKey: string; placeName: string; rating: number | null; url: string }
export interface PlannedPhoto { url: string; place: string }
export type Phase =
  | { kind: 'opening'; at: number; ms: number }
  | { kind: 'arrive'; city: number; at: number; ms: number }
  | { kind: 'photo'; city: number; photo: PlannedPhoto; n: number; at: number; ms: number }
  | { kind: 'circle'; city: number; at: number; ms: number }
  | { kind: 'leg'; from: number; to: number; mode: LegMode; km: number; at: number; ms: number }
  | { kind: 'end'; at: number; ms: number };
export interface CityPlan { phases: Phase[]; totalMs: number; cityStarts: number[] }

const MODES = new Set(['plane', 'train', 'bus', 'ferry']);
export const usesCityPlayback = (cityCount: number) => cityCount >= 2;

export function legModeAt(modes: unknown, i: number): LegMode {
  const m = Array.isArray(modes) ? modes[i] : null;
  return typeof m === 'string' && MODES.has(m) ? (m as LegMode) : 'car';
}

export function legDurationMs(km: number, film: boolean): number {
  if (film) return 3000;
  const t = Math.min(1, Math.max(0, (km - 200) / 600));
  return Math.round(4000 + t * 2000);
}

export const photoLimit = (film: boolean, cityCount: number) => (film || cityCount > 12 ? 3 : 5);

export function cityPhotos(photos: CityStopPhoto[], limit: number): PlannedPhoto[] {
  const ranked = [...photos].sort((a, b) =>
    (b.rating ?? -1) - (a.rating ?? -1) || a.dayIndex - b.dayIndex || a.order - b.order);
  const days = [...new Set(ranked.map((x) => x.dayIndex))].sort((a, b) => a - b);
  const out: CityStopPhoto[] = [];
  const usedPlaces = new Set<string>();
  const usedUrls = new Set<string>();
  // Pass 1: one per place, round-robin across days (each day offers its best unused place in turn).
  let progress = true;
  while (out.length < limit && progress) {
    progress = false;
    for (const d of days) {
      if (out.length >= limit) break;
      const next = ranked.find((x) => x.dayIndex === d && !usedPlaces.has(x.placeKey));
      if (next) { out.push(next); usedPlaces.add(next.placeKey); usedUrls.add(next.url); progress = true; }
    }
  }
  // Pass 2: only when short — the remaining photos in rank order.
  for (const x of ranked) {
    if (out.length >= limit) break;
    if (!usedUrls.has(x.url)) { out.push(x); usedUrls.add(x.url); }
  }
  return out.map((x) => ({ url: x.url, place: x.placeName }));
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 'S'}`;

export function openingEyebrow(cities: PlaybackCity[], days: number): string {
  const countries = new Set(cities.map((x) => x.countryCode ?? x.country)).size;
  return [plural(cities.length, 'CITY').replace('CITYS', 'CITIES'), countries > 1 ? plural(countries, 'COUNTRY').replace('COUNTRYS', 'COUNTRIES') : null, plural(days, 'DAY')]
    .filter(Boolean).join(' · ');
}

export function arriveCard(c: PlaybackCity, last: boolean): string {
  const head = `${c.name.toUpperCase()} · ${c.country.toUpperCase()}`;
  return last || !c.nights ? head : `${head} · ${plural(c.nights, 'NIGHT')}`;
}

export function circleCard(c: PlaybackCity): string {
  const nights = c.nights ? ` · ${c.nights} night${c.nights === 1 ? '' : 's'}` : '';
  return `${c.name}${nights} · ${c.placeCount} place${c.placeCount === 1 ? '' : 's'}`;
}

export function legCard(mode: LegMode, to: PlaybackCity, km: number): string {
  return `By ${mode} to ${to.name} · ${Math.round(km / 10) * 10} km`;
}

export function cityPlan(cities: PlaybackCity[], modes: unknown, photosByCity: PlannedPhoto[][], film: boolean): CityPlan {
  const phases: Phase[] = [];
  const cityStarts: number[] = [];
  let at = 0;
  const push = (ph: Phase) => { phases.push(ph); at += ph.ms; };
  push({ kind: 'opening', at, ms: 3000 });
  cities.forEach((city, i) => {
    cityStarts.push(at);
    push({ kind: 'arrive', city: i, at, ms: film ? 2000 : 3000 });
    const photos = photosByCity[i] ?? [];
    if (photos.length) photos.forEach((photo, n) => push({ kind: 'photo', city: i, photo, n, at, ms: film ? 2000 : 2500 }));
    else push({ kind: 'circle', city: i, at, ms: 4000 });
    const next = cities[i + 1];
    if (next) {
      const km = haversineMeters(city, next) / 1000;
      push({ kind: 'leg', from: i, to: i + 1, mode: legModeAt(modes, i), km, at, ms: legDurationMs(km, film) });
    }
  });
  push({ kind: 'end', at, ms: 2000 });
  return { phases, totalMs: at, cityStarts };
}

export function phaseAt(plan: CityPlan, ms: number): { index: number; phase: Phase; t: number } {
  const clamped = Math.max(0, Math.min(ms, plan.totalMs));
  let index = plan.phases.findIndex((ph) => clamped < ph.at + ph.ms);
  if (index < 0) index = plan.phases.length - 1;
  const phase = plan.phases[index];
  return { index, phase, t: Math.min(1, Math.max(0, (clamped - phase.at) / (phase.ms || 1))) };
}

export function cityAt(plan: CityPlan, ms: number): number {
  let city = 0;
  plan.cityStarts.forEach((start, i) => { if (ms >= start) city = i; });
  return city;
}

/** The line a leg is drawn on: planes a high great-circle arc, trains / ferries a gentle curve, road modes a curve too
 * (TripMapView swaps in the cached road route when it has one). Endpoints are exact. */
export function legLine(from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: LegMode): [number, number][] {
  if (mode === 'plane') {
    const arc = greatCircleArc(from, to, 48);
    arc[0] = [from.lng, from.lat];
    arc[arc.length - 1] = [to.lng, to.lat];
    return arc;
  }
  const bulge = mode === 'train' || mode === 'ferry' ? 0.12 : 0.06;
  const mx = (from.lng + to.lng) / 2 - (to.lat - from.lat) * bulge;
  const my = (from.lat + to.lat) / 2 + (to.lng - from.lng) * bulge;
  const pts: [number, number][] = [];
  for (let k = 0; k <= 48; k++) {
    const t = k / 48;
    const u = 1 - t;
    pts.push([u * u * from.lng + 2 * u * t * mx + t * t * to.lng, u * u * from.lat + 2 * u * t * my + t * t * to.lat]);
  }
  return pts;
}

export function pointAlong(line: [number, number][], t: number): [number, number] {
  if (line.length === 0) return [0, 0];
  if (t <= 0) return line[0];
  if (t >= 1) return line[line.length - 1];
  const seg: number[] = [0];
  for (let k = 1; k < line.length; k++) {
    seg.push(seg[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
  }
  const goal = t * seg[seg.length - 1];
  const k = seg.findIndex((s) => s >= goal);
  const f = (goal - seg[k - 1]) / (seg[k] - seg[k - 1] || 1);
  return [line[k - 1][0] + (line[k][0] - line[k - 1][0]) * f, line[k - 1][1] + (line[k][1] - line[k - 1][1]) * f];
}
```

- [ ] **Step 4: Ratings on stop photos**

In `utils/playback.ts`:
- Change `export interface StopPhoto { url: string; uid: string; name: string; avatarUrl: string | null }` to `export interface StopPhoto { url: string; uid: string; name: string; avatarUrl: string | null; rating?: number | null }`.
- Change the `reviews` parameter type to `{ uid: string; placeId: string; photoUrls: string[]; moderationHidden?: boolean; rating?: number | null }[]`.
- Change the push line to `for (const url of r.photoUrls) list.push({ url, ...who(r.uid), rating: r.rating ?? null });`.

In `hooks/useStopPhotos.ts`:
- Change the reviews array type the same way.
- Change the push to `reviews.push({ uid: String(r.authorUid), placeId: r.placeId, photoUrls: r.photoUrls, moderationHidden: r.moderationHidden === true, rating: typeof r.rating === 'number' ? r.rating : null });`.

- [ ] **Step 5: Run tests to verify they pass**

Run: `npx jest __tests__/utils/cityPlayback.test.ts __tests__/utils/playback.test.ts`
Expected: PASS. If `__tests__/utils/playback.test.ts` compares `StopPhoto` objects with `toEqual`, the added `rating: null` makes it fail. In that case update its expected objects to include `rating: null` for review photos, and ledger a Ruling.

- [ ] **Step 6: Commit**

```bash
git add utils/cityPlayback.ts utils/playback.ts hooks/useStopPhotos.ts __tests__/utils/cityPlayback.test.ts __tests__/utils/playback.test.ts
git commit -m "feat(playback): plan a multi-city playback as timed phases; photos ranked by rating"
```

---

### Task 4: App — the clock and the camera (pure)

**Files:**
- Create: `utils/cityClock.ts`
- Test: `__tests__/utils/cityClock.test.ts`

**Interfaces:**
- Consumes: Task 3's `CityPlan`, `Phase`, `PlaybackCity`, `phaseAt`, `legLine`, `pointAlong`, `LegMode`.
- Produces:
  - `export interface CityClock { status: 'idle' | 'playing' | 'paused' | 'done'; ms: number }`
  - `export type ClockAction = { type: 'play' } | { type: 'pause' } | { type: 'stop' } | { type: 'tick'; dt: number; totalMs: number } | { type: 'seek'; ms: number }`
  - `export const CLOCK_IDLE: CityClock`
  - `export function cityClock(s: CityClock, a: ClockAction): CityClock`
  - `export interface CityCamera { center: [number, number]; zoom: number; pitch: number; bearing: number }`
  - `export function cityCamera(plan: CityPlan, cities: PlaybackCity[], legLines: [number, number][][], ms: number): CityCamera`
  - `export function routeBounds(cities: PlaybackCity[]): { ne: [number, number]; sw: [number, number] }`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/utils/cityClock.test.ts
import { cityClock, CLOCK_IDLE, cityCamera, routeBounds } from '@/utils/cityClock';
import { cityPlan, legLine, type PlaybackCity } from '@/utils/cityPlayback';

const c = (index: number, name: string, lat: number, lng: number): PlaybackCity =>
  ({ index, name, country: 'X', countryCode: 'XX', nights: 2, lat, lng, dayIds: [], placeCount: 3 });
const cities = [c(0, 'Prague', 50.08, 14.43), c(1, 'Budapest', 47.5, 19.04)];
const plan = cityPlan(cities, ['train'], [[{ url: 'a', place: 'A' }], []], false);
const lines = [legLine(cities[0], cities[1], 'train')];

describe('cityClock', () => {
  it('play, tick, pause, resume, done', () => {
    let s = cityClock(CLOCK_IDLE, { type: 'play' });
    expect(s.status).toBe('playing');
    s = cityClock(s, { type: 'tick', dt: 1000, totalMs: plan.totalMs });
    expect(s.ms).toBe(1000);
    s = cityClock(s, { type: 'pause' });
    s = cityClock(s, { type: 'tick', dt: 1000, totalMs: plan.totalMs });
    expect(s.ms).toBe(1000);
    s = cityClock(cityClock(s, { type: 'play' }), { type: 'tick', dt: plan.totalMs, totalMs: plan.totalMs });
    expect(s).toEqual({ status: 'done', ms: plan.totalMs });
  });
  it('play after done restarts', () => {
    expect(cityClock({ status: 'done', ms: 99 }, { type: 'play' })).toEqual({ status: 'playing', ms: 0 });
  });
  it('seek clamps and keeps playing', () => {
    expect(cityClock({ status: 'paused', ms: 0 }, { type: 'seek', ms: -5 })).toEqual({ status: 'playing', ms: 0 });
  });
  it('stop resets', () => expect(cityClock({ status: 'playing', ms: 500 }, { type: 'stop' })).toEqual(CLOCK_IDLE));
  it('clock ignores media: ticks need only dt and the total (a photo that never loads cannot stall it)', () => {
    const s = cityClock({ status: 'playing', ms: 0 }, { type: 'tick', dt: 2500, totalMs: plan.totalMs });
    expect(s.ms).toBe(2500);
  });
});

describe('cityCamera', () => {
  it('opening frames the whole route from above', () => {
    const cam = cityCamera(plan, cities, lines, 100);
    expect(cam.pitch).toBe(0);
    expect(cam.zoom).toBeLessThan(8);
  });
  it('arrive ends close over the city', () => {
    const arrive = plan.phases.find((p) => p.kind === 'arrive')!;
    const cam = cityCamera(plan, cities, lines, arrive.at + arrive.ms - 1);
    expect(cam.zoom).toBeCloseTo(12.5, 0);
    expect(cam.center[0]).toBeCloseTo(cities[0].lng, 1);
  });
  it('camera at a paused leg position follows the icon on the line', () => {
    const leg = plan.phases.find((p) => p.kind === 'leg')!;
    const mid = cityCamera(plan, cities, lines, leg.at + leg.ms / 2);
    expect(mid.center[0]).toBeGreaterThan(cities[0].lng);
    expect(mid.center[0]).toBeLessThan(cities[1].lng);
    // The same ms always gives the same camera (pause/resume can't jump).
    expect(cityCamera(plan, cities, lines, leg.at + leg.ms / 2)).toEqual(mid);
  });
  it('photo phases drift the bearing slowly', () => {
    const photo = plan.phases.find((p) => p.kind === 'photo')!;
    const a = cityCamera(plan, cities, lines, photo.at).bearing;
    const b = cityCamera(plan, cities, lines, photo.at + photo.ms - 1).bearing;
    expect(Math.abs(b - a)).toBeGreaterThan(0);
    expect(Math.abs(b - a)).toBeLessThanOrEqual(20);
  });
});

describe('routeBounds', () => {
  it('covers every city', () => {
    const b = routeBounds(cities);
    expect(b.sw).toEqual([14.43, 47.5]);
    expect(b.ne).toEqual([19.04, 50.08]);
  });
});
```

- [ ] **Step 2: Run tests to verify they fail**

Run: `npx jest __tests__/utils/cityClock.test.ts`
Expected: FAIL, "Cannot find module '@/utils/cityClock'"

- [ ] **Step 3: Implement**

```ts
// utils/cityClock.ts
import { phaseAt, pointAlong, type CityPlan, type PlaybackCity } from '@/utils/cityPlayback';

/** The city-by-city playback's clock (pure). Only time moves it — never media — so a slow photo can't stall it. */
export interface CityClock { status: 'idle' | 'playing' | 'paused' | 'done'; ms: number }
export type ClockAction =
  | { type: 'play' } | { type: 'pause' } | { type: 'stop' }
  | { type: 'tick'; dt: number; totalMs: number }
  | { type: 'seek'; ms: number };
export const CLOCK_IDLE: CityClock = { status: 'idle', ms: 0 };

export function cityClock(s: CityClock, a: ClockAction): CityClock {
  switch (a.type) {
    case 'play': return s.status === 'done' || s.status === 'idle' ? { status: 'playing', ms: s.status === 'done' ? 0 : s.ms } : { ...s, status: 'playing' };
    case 'pause': return s.status === 'playing' ? { ...s, status: 'paused' } : s;
    case 'stop': return CLOCK_IDLE;
    case 'seek': return { status: 'playing', ms: Math.max(0, a.ms) };
    case 'tick': {
      if (s.status !== 'playing') return s;
      const ms = s.ms + a.dt;
      return ms >= a.totalMs ? { status: 'done', ms: a.totalMs } : { ...s, ms };
    }
  }
}

export interface CityCamera { center: [number, number]; zoom: number; pitch: number; bearing: number }

export function routeBounds(cities: PlaybackCity[]): { ne: [number, number]; sw: [number, number] } {
  const lngs = cities.map((c) => c.lng);
  const lats = cities.map((c) => c.lat);
  return { sw: [Math.min(...lngs), Math.min(...lats)], ne: [Math.max(...lngs), Math.max(...lats)] };
}

const CITY_ZOOM = 12.5;
const CITY_PITCH = 45;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** A zoom that roughly fits a span of degrees on a phone (Mapbox: 360° at zoom 0, ~390 pt wide). */
function zoomForSpan(deg: number): number {
  return Math.max(2, Math.min(10, Math.log2(360 / Math.max(deg, 0.01)) - 0.6));
}

/** Where the camera is at `ms` — a pure function of time, so a pause or a seek never makes it jump. */
export function cityCamera(plan: CityPlan, cities: PlaybackCity[], legLines: [number, number][][], ms: number): CityCamera {
  const { phase, t } = phaseAt(plan, ms);
  const b = routeBounds(cities);
  const overview: CityCamera = {
    center: [(b.sw[0] + b.ne[0]) / 2, (b.sw[1] + b.ne[1]) / 2],
    zoom: zoomForSpan(Math.max(b.ne[0] - b.sw[0], (b.ne[1] - b.sw[1]) * 1.6)),
    pitch: 0, bearing: 0,
  };
  const over = (i: number, bearing: number): CityCamera => ({ center: [cities[i].lng, cities[i].lat], zoom: CITY_ZOOM, pitch: CITY_PITCH, bearing });
  switch (phase.kind) {
    case 'opening':
    case 'end':
      return overview;
    case 'arrive': {
      const prevLeg = plan.phases.find((p) => p.kind === 'leg' && p.to === phase.city);
      const from = prevLeg ? { center: [cities[phase.city].lng, cities[phase.city].lat] as [number, number], zoom: 8, pitch: 30, bearing: 0 } : overview;
      const to = over(phase.city, 0);
      const e = ease(t);
      return { center: [lerp(from.center[0], to.center[0], e), lerp(from.center[1], to.center[1], e)], zoom: lerp(from.zoom, to.zoom, e), pitch: lerp(from.pitch, to.pitch, e), bearing: 0 };
    }
    case 'photo':
    case 'circle': {
      // A slow ~20° drift across the city's whole stay (all its photo / circle phases), never a spin.
      const stay = plan.phases.filter((p) => (p.kind === 'photo' || p.kind === 'circle') && p.city === phase.city);
      const start = stay[0].at;
      const span = stay.reduce((n, p) => n + p.ms, 0);
      return over(phase.city, ((ms - start) / (span || 1)) * 20);
    }
    case 'leg': {
      const line = legLines[phase.from] ?? [[cities[phase.from].lng, cities[phase.from].lat], [cities[phase.to].lng, cities[phase.to].lat]];
      const [lng, lat] = pointAlong(line, ease(t));
      const spanDeg = Math.max(Math.abs(cities[phase.to].lng - cities[phase.from].lng), Math.abs(cities[phase.to].lat - cities[phase.from].lat) * 1.6);
      // Lift off the city, cruise framing the leg, settle toward the next city's approach.
      const cruise = Math.min(zoomForSpan(spanDeg * 1.4), 9);
      const zoom = t < 0.2 ? lerp(CITY_ZOOM - 3, cruise, t / 0.2) : t > 0.8 ? lerp(cruise, 8, (t - 0.8) / 0.2) : cruise;
      return { center: [lng, lat], zoom, pitch: 30, bearing: 0 };
    }
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx jest __tests__/utils/cityClock.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add utils/cityClock.ts __tests__/utils/cityClock.test.ts
git commit -m "feat(playback): city-by-city clock and camera (pure)"
```

---

### Task 5: App — leg modes hook and offline cache

**Files:**
- Create: `hooks/useLegModes.ts`
- Modify: `utils/offlineCache.ts:15` (`TRIP_DETAILS` gains `'legModes'`)
- Test: `__tests__/utils/offlineCache.test.ts` (add one case)

**Interfaces:**
- Consumes: `db` from `@/services/firebase`.
- Produces: `export function useLegModes(tripId: string, enabled: boolean): unknown` (the stored `modes` array, or `null`; Task 3's `legModeAt` makes it safe).

- [ ] **Step 1: Write the failing test**

Add to `__tests__/utils/offlineCache.test.ts`, inside its existing `describe('shouldPersistQuery', …)` (or at the end of the file in a new describe if that block is named differently):

```ts
it('keeps an offline trip’s leg modes', () => {
  expect(shouldPersistQuery(['legModes', 't1'], true, new Set(['t1']), 'u1')).toBe(true);
  expect(shouldPersistQuery(['legModes', 't2'], true, new Set(['t1']), 'u1')).toBe(false);
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/utils/offlineCache.test.ts -t "leg modes"`
Expected: FAIL (`expected true, received false`)

- [ ] **Step 3: Implement**

In `utils/offlineCache.ts`, line 15: `const TRIP_DETAILS = new Set(['trip', 'tripBookings', 'packingItems', 'legModes']);`

```ts
// hooks/useLegModes.ts
import { doc, getDoc } from 'firebase/firestore';
import { useQuery } from '@tanstack/react-query';
import { db } from '@/services/firebase';

/**
 * Each leg's travel mode for the city-by-city playback (`trips/{id}/travel/legModes`, server-written —
 * functions/src/legModes.ts). Unknown until it loads; a missing doc or a refused read is `null`, which draws cars.
 */
export function useLegModes(tripId: string, enabled: boolean): unknown {
  const { data } = useQuery({
    queryKey: ['legModes', tripId],
    enabled: enabled && !!tripId,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const snap = await getDoc(doc(db, 'trips', tripId, 'travel', 'legModes')).catch(() => null);
      return snap?.exists() ? (snap.get('modes') ?? null) : null;
    },
  });
  return data ?? null;
}
```

- [ ] **Step 4: Run tests**

Run: `npx jest __tests__/utils/offlineCache.test.ts`
Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add hooks/useLegModes.ts utils/offlineCache.ts __tests__/utils/offlineCache.test.ts
git commit -m "feat(playback): read a trip's leg modes (cached offline with the trip)"
```

---

### Task 6: App — city mode in the trip map

**Files:**
- Create: `components/trip/CityPlaybackCard.tsx`
- Create: `utils/cityPlaybackInput.ts` (pure builders from the map's data → `PlaybackCity[]` and per-city photos)
- Modify: `components/trip/TripMapView.tsx`
- Test: `__tests__/utils/cityPlaybackInput.test.ts`

**Interfaces:**
- Consumes: Tasks 3–5 (`cityPlan`, `cityPhotos`, `photoLimit`, `usesCityPlayback`, `legLine`, `pointAlong`, `openingEyebrow`, `arriveCard`, `circleCard`, `legCard`, `phaseAt`, `cityAt`, `cityClock`, `CLOCK_IDLE`, `cityCamera`, `useLegModes`); in `TripMapView`: `days` (with `id`, `dayNumber`, `destinationIndex`), `tripStops` (`activity.id`, `activity.placeId`, `activity.placeName`, `activity.title`, `activity.order`, `dayId`, `lat`, `lng`), `photosByStop`, the trip's destinations prop (see Step 1).
- Produces:
  - `export function playbackCities(dests: { name: string; countryCode?: string | null; nights?: number | null; lat?: number | null; lng?: number | null }[], days: { id: string; dayNumber: number; destinationIndex?: number | null }[], stops: { dayId: string; lat: number; lng: number }[], countryName: (code: string | null) => string): PlaybackCity[]`
  - `export function photosPerCity(cities: PlaybackCity[], days: { id: string; dayNumber: number }[], stops: { id: string; dayId: string; placeId: string | null; name: string; order: number }[], photosByStop: Record<string, { url: string; rating?: number | null }[]>, limit: number): PlannedPhoto[][]`

- [ ] **Step 1: Find the trip's destinations in `TripMapView`**

Run: `grep -n "destinations\|additionalDestinations\|dayCities" components/trip/TripMapView.tsx | head -20` and `grep -n "<TripMapView" -A25 app/trip/\[id\].tsx | head -40`.

Expected: `TripMapView` receives the trip's cities (or `dayCities: Record<dayId, string>`). If it does **not** receive an array of destinations with `lat`/`lng`/`nights`/`countryCode`, add a prop `cities?: { name: string; countryCode?: string | null; nights?: number | null; lat?: number | null; lng?: number | null }[]` and pass `[trip.destination, ...(trip.additionalDestinations ?? [])]` from `app/trip/[id].tsx`. Ledger the exact prop used.

- [ ] **Step 2: Write the failing tests for the pure builders**

```ts
// __tests__/utils/cityPlaybackInput.test.ts
import { playbackCities, photosPerCity } from '@/utils/cityPlaybackInput';

const dests = [
  { name: 'Prague', countryCode: 'CZ', nights: 2, lat: 50.08, lng: 14.43 },
  { name: 'Vienna', countryCode: 'AT', nights: 1, lat: 48.21, lng: 16.37 },
  { name: 'Prague', countryCode: 'CZ', nights: 1, lat: 50.08, lng: 14.43 },
];
const days = [
  { id: 'd1', dayNumber: 1, destinationIndex: 0 }, { id: 'd2', dayNumber: 2, destinationIndex: 0 },
  { id: 'd3', dayNumber: 3, destinationIndex: 1 }, { id: 'd4', dayNumber: 4, destinationIndex: 2 }, { id: 'd5', dayNumber: 5, destinationIndex: 2 },
];
const stops = [
  { id: 's1', dayId: 'd1', placeId: 'p1', name: 'Old Town', order: 0, lat: 50.087, lng: 14.42 },
  { id: 's3', dayId: 'd3', placeId: 'p3', name: 'Belvedere', order: 0, lat: 48.19, lng: 16.38 },
  { id: 's4', dayId: 'd4', placeId: 'p4', name: 'Castle', order: 0, lat: 50.09, lng: 14.40 },
];
const countryName = (c: string | null) => ({ CZ: 'Czechia', AT: 'Austria' } as Record<string, string>)[c ?? ''] ?? '';

describe('playbackCities', () => {
  it('one entry per visit, in route order, with its own days and placed-stop count', () => {
    const out = playbackCities(dests, days, stops, countryName);
    expect(out.map((c) => [c.name, c.dayIds, c.placeCount])).toEqual([
      ['Prague', ['d1', 'd2'], 1], ['Vienna', ['d3'], 1], ['Prague', ['d4', 'd5'], 1],
    ]);
    expect(out[0].country).toBe('Czechia');
  });
  it('a city with no position uses the average of its stops', () => {
    const out = playbackCities([{ ...dests[0], lat: null, lng: null }, dests[1]], days.slice(0, 3), stops, countryName);
    expect(out[0].lat).toBeCloseTo(50.087);
  });
  it('a city with no position and no stops is dropped', () => {
    const out = playbackCities([{ name: 'Nowhere', countryCode: null, nights: 1, lat: null, lng: null }, dests[1]], [{ id: 'd3', dayNumber: 1, destinationIndex: 1 }], stops, countryName);
    expect(out.map((c) => c.name)).toEqual(['Vienna']);
    expect(out[0].index).toBe(0);
  });
});

describe('photosPerCity', () => {
  it('same city twice: each visit gets only its own days’ photos', () => {
    const cities = playbackCities(dests, days, stops, countryName);
    const photos = { s1: [{ url: 'old.jpg', rating: 5 }], s4: [{ url: 'castle.jpg', rating: 4 }], s3: [] };
    const out = photosPerCity(cities, days, stops, photos, 5);
    expect(out.map((ps) => ps.map((p) => p.url))).toEqual([['old.jpg'], [], ['castle.jpg']]);
  });
});
```

- [ ] **Step 3: Run to verify they fail**

Run: `npx jest __tests__/utils/cityPlaybackInput.test.ts`
Expected: FAIL, "Cannot find module '@/utils/cityPlaybackInput'"

- [ ] **Step 4: Implement the builders**

```ts
// utils/cityPlaybackInput.ts
import { cityPhotos, type CityStopPhoto, type PlannedPhoto, type PlaybackCity } from '@/utils/cityPlayback';

type Dest = { name: string; countryCode?: string | null; nights?: number | null; lat?: number | null; lng?: number | null };
type Day = { id: string; dayNumber: number; destinationIndex?: number | null };

/** The trip's cities as playback steps: each visit is its own step (Prague → Vienna → Prague is three), with its own days. */
export function playbackCities(dests: Dest[], days: Day[], stops: { dayId: string; lat: number; lng: number }[], countryName: (code: string | null) => string): PlaybackCity[] {
  const out: PlaybackCity[] = [];
  dests.forEach((d, i) => {
    const dayIds = days.filter((x) => (x.destinationIndex ?? 0) === i).sort((a, b) => a.dayNumber - b.dayNumber).map((x) => x.id);
    const own = stops.filter((s) => dayIds.includes(s.dayId));
    const lat = typeof d.lat === 'number' ? d.lat : own.length ? own.reduce((n, s) => n + s.lat, 0) / own.length : null;
    const lng = typeof d.lng === 'number' ? d.lng : own.length ? own.reduce((n, s) => n + s.lng, 0) / own.length : null;
    if (lat == null || lng == null) return;
    out.push({ index: out.length, name: d.name, country: countryName(d.countryCode ?? null), countryCode: d.countryCode ?? null, nights: d.nights ?? null, lat, lng, dayIds, placeCount: own.length });
  });
  return out;
}

export function photosPerCity(
  cities: PlaybackCity[], days: { id: string; dayNumber: number }[],
  stops: { id: string; dayId: string; placeId: string | null; name: string; order: number }[],
  photosByStop: Record<string, { url: string; rating?: number | null }[]>, limit: number,
): PlannedPhoto[][] {
  return cities.map((city) => {
    const list: CityStopPhoto[] = [];
    for (const s of stops) {
      const dayIndex = city.dayIds.indexOf(s.dayId);
      if (dayIndex < 0) continue;
      for (const ph of photosByStop[s.id] ?? []) {
        list.push({ stopId: s.id, dayIndex, order: s.order, placeKey: s.placeId || s.id, placeName: s.name, rating: ph.rating ?? null, url: ph.url });
      }
    }
    return cityPhotos(list, limit);
  });
}
```

Run: `npx jest __tests__/utils/cityPlaybackInput.test.ts`
Expected: PASS

- [ ] **Step 5: The card component**

```tsx
// components/trip/CityPlaybackCard.tsx
import React, { useEffect, useRef } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Airplane, Boat, Bus, Car, Train, type Icon } from 'phosphor-react-native';
import { SPRING } from '@/constants/motion';
import { FontWeight } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';
import type { LegMode, Phase } from '@/utils/cityPlayback';

export const LEG_ICONS: Record<LegMode, Icon> = { plane: Airplane, train: Train, bus: Bus, ferry: Boat, car: Car };

/**
 * City-by-city playback's caption and print, over the always-dark trip map (spec 2026-12-09): the arrive / circle /
 * leg card, and the current photo as a framed print with its place's name. Springs in on each phase.
 */
export function CityPlaybackCard({ phase, card, bottom }: { phase: Phase; card: string; bottom: number }) {
  const pop = useRef(new Animated.Value(0)).current;
  const key = `${phase.kind}:${phase.at}`;
  useEffect(() => {
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, ...SPRING }).start();
  }, [key, pop]); // eslint-disable-line react-hooks/exhaustive-deps -- once per phase
  const photo = phase.kind === 'photo' ? phase.photo : null;
  const LegIcon = phase.kind === 'leg' ? LEG_ICONS[phase.mode] : null;
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });
  return (
    <View pointerEvents="none" style={[styles.wrap, { bottom }]}>
      {photo ? (
        <Animated.View style={[styles.print, { opacity: pop, transform: [{ scale }] }]}>
          <Image source={{ uri: photo.url }} style={styles.photo} contentFit="cover" cachePolicy="disk" />
          <Text style={styles.place} numberOfLines={1}>{photo.place}</Text>
        </Animated.View>
      ) : null}
      {card ? (
        <Animated.View style={[styles.card, { opacity: pop }]}>
          {LegIcon ? <LegIcon size={16} color="#F5F3F9" weight="duotone" /> : null}
          <Text style={styles.cardText} numberOfLines={1} accessibilityLiveRegion="polite">{card}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 20, right: 20, alignItems: 'center', gap: Spacing['3'] },
  print: { backgroundColor: '#F5F3F9', padding: 8, paddingBottom: 10, borderRadius: 6, transform: [{ rotate: '-2deg' }] },
  photo: { width: 220, height: 220, borderRadius: 2 },
  place: { marginTop: 8, color: '#1F1C19', fontSize: 13, fontWeight: FontWeight.medium, maxWidth: 220 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(11,10,18,0.78)', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999 },
  cardText: { color: '#F5F3F9', fontSize: 12, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
});
```

(`TripMapView` is an always-dark screen, so fixed dark-palette hex values are allowed here, as in `FilmOverlay`.)

- [ ] **Step 6: Wire city mode into `TripMapView`**

All edits in `components/trip/TripMapView.tsx`.

**(a) Imports**, beside the existing playback imports:

```ts
import { CityPlaybackCard, LEG_ICONS } from '@/components/trip/CityPlaybackCard';
import { arriveCard, circleCard, cityAt, cityPlan, legCard, legLine, openingEyebrow as cityEyebrow, phaseAt, photoLimit, pointAlong, usesCityPlayback } from '@/utils/cityPlayback';
import { CLOCK_IDLE, cityCamera, cityClock } from '@/utils/cityClock';
import { photosPerCity, playbackCities } from '@/utils/cityPlaybackInput';
import { useLegModes } from '@/hooks/useLegModes';
```

**(b) State and plan**, right after `const directorPlan = useMemo(...)` (line ~462). Use the destinations from Step 1 as `cityDests`, and a `countryName` helper:
- Use the app's existing country-name lookup if `grep -rn "countryName\|COUNTRY_INFO" constants utils | head` finds one; `constants/countryInfo.ts` has names.
- Otherwise use `(code) => code ?? ''`, and ledger a Ruling.

```ts
  // City-by-city playback (spec 2026-12-09): a trip with two or more cities plays city by city instead of stop by stop.
  const playCities = useMemo(
    () => playbackCities(cityDests ?? [], days, tripStops.map((st) => ({ dayId: st.dayId, lat: st.lat, lng: st.lng })), countryName),
    [cityDests, days, tripStops],
  );
  const cityMode = usesCityPlayback(playCities.length) && !actualMode;
  const legModesDoc = useLegModes(tripId, cityMode);
  const [clock, clockDispatch] = useReducer(cityClock, CLOCK_IDLE);
  const cityActive = clock.status === 'playing' || clock.status === 'paused';
  const cityPhotosPlanned = useMemo(() => photosPerCity(
    playCities, days,
    tripStops.map((st) => ({ id: st.activity.id, dayId: st.dayId, placeId: st.activity.placeId || null, name: st.activity.placeName || st.activity.title, order: st.activity.order ?? 0 })),
    // Video: only on trips you're on (same rule as filmPhotos).
    filming && !canEdit ? {} : photosByStop,
    photoLimit(filming, playCities.length),
  ), [playCities, days, tripStops, photosByStop, filming, canEdit]);
  const cityPlanned = useMemo(() => cityPlan(playCities, legModesDoc, cityPhotosPlanned, filming), [playCities, legModesDoc, cityPhotosPlanned, filming]);
  const cityLegLines = useMemo(
    () => playCities.slice(1).map((to, i) => legLine(playCities[i], to, (cityPlanned.phases.find((p) => p.kind === 'leg' && p.from === i) as { mode: never } | undefined)?.mode ?? 'car')),
    [playCities, cityPlanned],
  );
  const cityNow = cityMode ? phaseAt(cityPlanned, clock.ms) : null;
```

Add `useReducer` to the React import if it isn't there.

**(c) Photos load for city mode too:** change `enabled: flying || film !== 'idle',` in the `useStopPhotos` call to `enabled: flying || cityActive || film !== 'idle',`.
- If `cityActive` is declared after that call, move the `useReducer` line for `clock` above the `useStopPhotos` call.

**(d) `flying` covers city mode:** right after (b), add:

```ts
  const playing = flying || cityActive;
```

Then replace `flying` with `playing` in exactly these places, which hide chrome or show the controls during playback:
- the `basemapConfig_` memo;
- the condition that renders the flyover controls block (`{flying ? (` around the `styles.flyControls` view, found with `grep -n "flyControls" components/trip/TripMapView.tsx`);
- the `!flying` guards on the ungrounded panels.

Do not change `flying` inside the flyover reducer effects.

**(e) The clock loop**, beside the flyover's tick effect:

```ts
  useEffect(() => {
    if (clock.status !== 'playing') return;
    let frame = 0;
    let last = Date.now();
    const loop = () => {
      const now = Date.now();
      if (now - last >= 33) {
        clockDispatch({ type: 'tick', dt: Math.min(100, now - last), totalMs: cityPlanned.totalMs });
        last = now;
      }
      frame = requestAnimationFrame(loop);
    };
    frame = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(frame);
  }, [clock.status, cityPlanned.totalMs]);
```

**(f) The camera:** sent at most every 250 ms, as a short linear move to where the plan says it should be. Pure `cityCamera` guarantees pause and seek never jump.

```ts
  const lastCitySend = useRef(0);
  useEffect(() => {
    if (!cityMode || clock.status !== 'playing') return;
    const now = Date.now();
    if (now - lastCitySend.current < 250) return;
    lastCitySend.current = now;
    const cam = cityCamera(cityPlanned, playCities, cityLegLines, clock.ms + 250);
    cameraRef.current?.setCamera({ centerCoordinate: cam.center, zoomLevel: cam.zoom, pitch: cam.pitch, heading: cam.bearing, animationDuration: 250, animationMode: 'linearTo' });
  }, [cityMode, clock.status, clock.ms, cityPlanned, playCities, cityLegLines, cameraRef]);
```

**(g) Play / pause / stop / pills / film start:** route to the city clock in city mode.
- In `handlePlay`, before the final `dispatch(...)`:
  ```ts
  if (cityMode) { clockDispatch(clock.status === 'playing' ? { type: 'pause' } : { type: 'play' }); return; }
  ```
  and add `cityMode, clock.status` to its deps.
- In `handleStopFlyover`: add `clockDispatch({ type: 'stop' });` next to `dispatch({ type: 'stop' })`.
- In `finishFilm`: add `clockDispatch({ type: 'stop' });` next to `dispatch({ type: 'stop' })`.
- In `recordVideo`, both places that call `dispatch({ type: 'play', timing: tickTimingRef.current });`: replace with `startPlaybackRef.current();` and define, above `recordVideo`:

```ts
  const startPlaybackRef = useRef(() => {});
  startPlaybackRef.current = () => (cityMode ? clockDispatch({ type: 'play' }) : dispatch({ type: 'play', timing: tickTimingRef.current }));
```

- The "flyover finished" film effect: change its condition to `if (film !== 'flying' || (cityMode ? clock.status !== 'done' : flyover.status !== 'done')) return;` and add `cityMode, clock.status` to its deps.
- Also: `canFly` gates recording (`canRecord`). Change `const canRecord = recorderAvailable && canFly && placedStopCount >= 2;` to `const canRecord = recorderAvailable && (canFly || cityMode) && placedStopCount >= 2;`.

**(h) Controls:** in the controls block (the `styles.flyControls` view):
- The play button's `accessibilityLabel` and icon read `(cityMode ? clock.status : flyover.status) === 'playing'`.
- Replace the day-chip `ScrollView`'s children with city chips when `cityMode`:

```tsx
              {cityMode ? playCities.map((c, i) => {
                const active = i === cityAt(cityPlanned, clock.ms);
                return (
                  <TouchableOpacity
                    key={`${c.name}-${i}`}
                    onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); clockDispatch({ type: 'seek', ms: cityPlanned.cityStarts[i] }); }}
                    style={[styles.dayChip, { borderColor: palette.days[i % palette.days.length] }, active && { backgroundColor: palette.days[i % palette.days.length] }]}
                    accessibilityLabel={`Jump to ${c.name}`}
                    accessibilityState={{ selected: active }}
                  >
                    <Text style={[styles.dayChipText, { color: active ? '#0B0A12' : colors.text.primary }]}>{c.name}</Text>
                  </TouchableOpacity>
                );
              }) : flightPaths.map((d, i) => { /* existing day chips, unchanged */ })}
```

(Keep the existing day-chip JSX inside the `: flightPaths.map(...)` branch exactly as it is.)

**(i) The legs and the moving icon** inside the `MapView`:
- Hide the day routes while in city mode: add `cityMode && cityActive` to whatever hides `routesCollection`. Simplest: render the existing routes `ShapeSource` only when `!(cityMode && cityActive)`.
- Then add, after it:

```tsx
          {cityMode && cityActive ? (
            <>
              <Mapbox.ShapeSource id="city-legs" shape={{
                type: 'FeatureCollection',
                features: cityLegLines.map((coords, i) => ({ type: 'Feature', properties: { i, shown: cityNow && (cityNow.phase.kind === 'leg' ? i <= cityNow.phase.from : cityAt(cityPlanned, clock.ms) > i) ? 1 : 0, color: palette.days[i % palette.days.length] }, geometry: { type: 'LineString', coordinates: coords } })),
              }}>
                <Mapbox.LineLayer id="city-legs-line" style={{ lineColor: ['get', 'color'], lineWidth: 4, lineOpacity: ['get', 'shown'], lineEmissiveStrength: 1, lineCap: 'round', lineJoin: 'round' }} />
              </Mapbox.ShapeSource>
              {cityNow?.phase.kind === 'leg' ? (() => {
                const ph = cityNow.phase;
                const Icon = LEG_ICONS[ph.mode];
                return (
                  <Mapbox.MarkerView coordinate={pointAlong(cityLegLines[ph.from], cityNow.t)} allowOverlap>
                    <View style={[styles.legIcon, { backgroundColor: palette.days[ph.from % palette.days.length] }]}>
                      <Icon size={18} color="#0B0A12" weight="fill" />
                    </View>
                  </Mapbox.MarkerView>
                );
              })() : null}
            </>
          ) : null}
```

- Match the import name the file already uses for Mapbox (`Mapbox.` vs named imports like `ShapeSource`), found with `grep -n "ShapeSource" components/trip/TripMapView.tsx | head -3`.
- Add to the module-level styles: `legIcon: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', borderWidth: 2, borderColor: '#F5F3F9' },`.

**(j) Card and print:**
- **Playback:** when `cityMode && cityActive && !filming && cityNow`, render `<CityPlaybackCard phase={cityNow.phase} card={cityCardText} bottom={insets.bottom + 96} />` just above the controls block.
- **Film:** pass the city card and print into the existing `FilmOverlay`:
  - `eyebrow={cityMode ? cityEyebrow(playCities, days.length) : openingEyebrow(tripStartDate, tripEndDate, days.length)}`;
  - `caption={cityMode ? cityCardText : filmCaption}`;
  - `photo={cityMode ? (cityNow?.phase.kind === 'photo' ? { uri: cityNow.phase.photo.url, place: cityNow.phase.photo.place } : null) : filmPhoto}`.

Define `cityCardText` after (b):

```ts
  const cityCardText = !cityNow ? '' : (() => {
    const ph = cityNow.phase;
    if (ph.kind === 'opening') return cityEyebrow(playCities, days.length);
    if (ph.kind === 'arrive' || ph.kind === 'photo') return arriveCard(playCities[ph.city], ph.city === playCities.length - 1);
    if (ph.kind === 'circle') return circleCard(playCities[ph.city]);
    if (ph.kind === 'leg') return legCard(ph.mode, playCities[ph.to], ph.km);
    return '';
  })();
```

**(k) Film photo preloading:**
- In `recordVideo`, the prefetch line builds `urls` from `filmPhotos`. In city mode, prefetch the planned prints instead:
  ```ts
  const urls = cityMode
    ? cityPhotosPlanned.flat().map((p) => p.url)
    : [...filmPhotos].map((id) => photosByStop[id]?.[0]?.url).filter((u): u is string => !!u);
  ```
  Add `cityMode, cityPhotosPlanned` to its deps.
- **Playback (not film):** prefetch the next city's prints when a city's arrive phase starts:

```ts
  useEffect(() => {
    if (!cityMode || !cityActive || cityNow?.phase.kind !== 'arrive') return;
    const next = cityPhotosPlanned[cityNow.phase.city + 1] ?? [];
    [...(cityPhotosPlanned[cityNow.phase.city] ?? []), ...next].forEach((p) => { Image.prefetch(p.url).catch(() => false); });
  }, [cityMode, cityActive, cityNow?.phase.kind === 'arrive' ? cityNow.phase.city : -1]); // eslint-disable-line react-hooks/exhaustive-deps -- once per city
```

- [ ] **Step 7: Type-check, lint, full suite**

Run: `npx tsc --noEmit -p . 2>&1 | tail -20`
Expected: no new errors in the touched files (compare against `git stash`-free baseline: errors listed must not mention `TripMapView`, `CityPlaybackCard`, `cityPlayback`, `cityClock`, `cityPlaybackInput`, `useLegModes`).

Run: `npm run lint 2>&1 | tail -15`
Expected: no new errors in the touched files.

Run: `npx jest 2>&1 | tail -5`
Expected: all suites pass.

- [ ] **Step 8: Commit**

```bash
git add components/trip/CityPlaybackCard.tsx components/trip/TripMapView.tsx utils/cityPlaybackInput.ts __tests__/utils/cityPlaybackInput.test.ts app/trip/\[id\].tsx
git commit -m "feat(playback): multi-city trips play city by city — photos per city, legs by how they travelled"
```

---

### Task 7: Docs and privacy policy

**Files:**
- Modify: `CLAUDE.md` (a bullet under Utils, beside "Flyover director")
- Modify: `hosting/privacy.html` (one sentence)

- [ ] **Step 1: CLAUDE.md bullet**

Add after the **Flyover director** bullet:

```markdown
- **City-by-city playback** (spec `docs/superpowers/specs/2026-12-09-city-by-city-playback-design.md`; pure `utils/cityPlayback.ts`, `utils/cityClock.ts`, `utils/cityPlaybackInput.ts`; `components/trip/CityPlaybackCard`; `hooks/useLegModes`) — trips with **≥ 2 cities** play city by city instead of the flyover director: opening (whole route, `N CITIES · M COUNTRIES · D DAYS`) → each city (fly in, up to 5 photos at 2.5 s ranked by review rating, one per place, round-robin across its days — or a 4 s circle with "{City} · n nights · k places") → the leg to the next city (4–6 s by distance) drawn by **how they travelled** → end. Film: 3 photos at 2 s, 3 s legs. Each visit of a city is its own step. Leg modes come from the members' bookings linked to the trip, decided on the server (pure `functions/src/legModes.ts`, `legModeFunctions.ts`: a pass to an airport ≤ 100 km from the next city on its arrival day = plane; a reservation with `transitMode` and a matching `placeCity` = train/bus/ferry; priority plane > train > ferry > bus; else car) and stored as **modes only** in `trips/{id}/travel/legModes` (readable like the trip, server-written; recomputed on booking writes and trip city/night/date/member changes). Backfill: `node scripts/backfill-leg-modes.mjs [--dry-run] [--trip ID]` (after `cd functions && npm run build`). The clock (`cityClock`) moves only with time, never media, and the camera is a pure function of time (`cityCamera`), so pause/seek never jump
```

- [ ] **Step 2: Privacy policy sentence**

Run: `grep -n "playback\|flyover" hosting/privacy.html | head -5`.

Add after the sentence that covers trip playback or sharing trips (or at the end of the trips section if there is none):

```html
<p>When a trip visits more than one city, its playback shows how you travelled between them (plane, train, bus, ferry or car), worked out from bookings you linked to the trip. Only the type of travel is shown — never times, codes, seats or stations — and only to people who can already see the trip.</p>
```

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md hosting/privacy.html
git commit -m "docs: city-by-city playback (CLAUDE.md, privacy policy)"
```

---

## Self-review notes

- **Spec coverage:**

  | Spec requirement | Task |
  |---|---|
  | Applies to ≥ 2 cities | 3, 6 |
  | Opening / arrive / photos / circle / leg / end timings, and film timings | 3 |
  | > 12 cities → 3 photos | 3 |
  | Photo selection and spread | 3 + 6 builders |
  | Prints preload and never stall | 4 clock, 6k |
  | Leg modes: rules, storage, priority, 100 km, recompute triggers, deletion, backfill | 1, 2 |
  | App drawing by mode | 3 `legLine`, 6i |
  | Car legs on the cached road route | ⚠ see ruling below |
  | City pills | 6h |
  | Same city twice | 6 builders |
  | Missing position | 6 builders |
  | Offline | 5 |
  | Video photos only on trips you're on | 6b |
  | Privacy sentence | 7 |
  | Release | owner's call, not a task |

- **Ruling (plan-level):** the spec says car/bus legs use the road route from the route cache. The plan draws them as a shallow curve (`legLine`, bulge 0.06).
  - Why: the cache is keyed by day-route stop pairs, so city centre → city centre legs are never in it; fetching them would add Directions calls for every viewer who can edit.
  - Cost if wrong: car legs look like gentle curves rather than roads. Reversible later by adding the two city points to `allMissing` for editors.
- **Deletion:** `onTripWrittenLegModes` runs on delete (`legInputsChanged(before, undefined)` is true) and `syncLegModes` deletes the doc, so no change to the trip-deletion cleanup is needed.
