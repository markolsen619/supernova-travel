# Smart Import Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A forwarded email for a booking already in the wallet updates it instead of duplicating it, by the trust rules: fill blanks, apply changes with history and Undo, never overwrite the person's edits, never delete. Duplicates already in a wallet can be merged.

**Architecture:**
- **Server:** the pure `functions/src/bookingMerge.ts` decides whether an incoming booking is the same (sure / probably / new) and what changes: fills, changes, suggestions, cancellation, history. The email import (`emailImportFunctions.ts`) uses it in place of today's flight-only `existingPassFor` + silent `emailPassUpdate`. A callable `mergeBookings` combines two bookings.
- **App:** pure helpers (`utils/importHistory.ts`, `utils/bookingDuplicates.ts`) drive banners on the booking screens, an "Updated from your email" history with Undo, and a duplicate-review banner in the wallet. The edit forms record which fields the person changed (`userEdited`).

**Tech Stack:** Firebase Functions v2 + Admin SDK, Gemini (existing prompt), Expo SDK 54 / React Native, TanStack Query, Jest (pure tests only).

**Spec:** `docs/superpowers/specs/2026-12-11-getting-bookings-in-design.md` (this plan covers **Smart import**: spec build steps 1–2. **Find my bookings** gets its own plan.)

## Global Constraints

**The trust rules (binding):**
1. **Merge only when sure:**
   - same kind + same confirmation code (case-insensitive, spaces and dashes removed);
   - flights: same flight number within 18 h.
   "Probably the same" (same kind, same day, same place or name, no code on one side) is never merged automatically. It is saved with `possibleDuplicateOf`.
2. **Filling a blank** is automatic and announced.
3. **Changing a value** is applied, recorded in history (field, old → new, the email's sent time, source) and undoable. An email sent before the last one applied changes nothing.
4. **Fields in `userEdited`** are never overwritten. The email's value goes to `importSuggestions`.
5. **Nothing is deleted by an import.** A cancellation sets `cancelledByImport`.
6. **The calendar** (`source: 'calendar'`, used by the next plan) only fills blanks.

**New optional fields on `boarding_passes` and `reservations`:**
- `importHistory` (newest first, ≤ 20 entries);
- `lastImportSentAtMs`;
- `importSuggestions`;
- `possibleDuplicateOf`;
- `cancelledByImport`;
- `userEdited`.

Older apps ignore them.

**Never touched by an import:** `ownerUid`, `tripId`, `tripLink`, `tripSuggestions`, `tripLinkDismissed`, `sharedWithTrip`, `showInCalendar`, Wallet / Apple / Google pass fields, `status`, `dayOf`, `title`, `flightNumber`, `type`, `transitMode`.

**Old app versions:** notification types stay the existing `email_import_pass` / `email_import_reservation` / `email_import_batch`, so taps route on every app version.

**Repo rules:**
- server deploys and merges need the owner's OK;
- functions code that's unit-tested imports no firebase-admin;
- app UI follows CLAUDE.md: `useTheme()` colours, no emoji, Phosphor icons, ≥ 44 pt targets, sentence case, haptics.

## Review Focus

1. **One order code for an outbound and a return train** (RegioJet issues one code for both legs): the return leg must not merge into the outbound. A sure match needs the same code and the same day; for stays, overlapping dates. Pinned in Task 1 (`same code, different day is a different booking`).
2. **One email holding two bookings that share a code** (outbound + return): each matches its own saved leg, and no saved booking is used twice. Pinned in Task 1 (`each saved booking is matched once`).
3. **A reminder that repeats exactly what's saved:** no history entry, no notification, no new booking. Pinned in Task 2 (`identical email changes nothing`) and Task 3 (no push when nothing changed).
4. **Undo after a later email:** Undo writes back the change's own `from` values and marks only that entry undone; other entries are untouched. Pinned in Task 5 (`undo restores only that change`).
5. **The person blanked a field on purpose and edited the booking:** the blanked field is in `userEdited`, so an email can't refill it silently; it becomes a suggestion. Pinned in Task 2 (`user-edited blank becomes a suggestion`) and Task 5 (`editedFields` includes cleared fields).

---

### Task 1: Server: match an incoming booking against the wallet (pure)

**Files:**
- Create: `functions/src/bookingMerge.ts`
- Test: `__tests__/functions/bookingMerge.test.ts`

**Interfaces:**
- Produces:
  - `export type Collection = 'boarding_passes' | 'reservations'`
  - `export interface Saved { id: string; collection: Collection; data: Record<string, any> }`
  - `export type Match = { kind: 'sure'; id: string } | { kind: 'probably'; id: string } | { kind: 'new' }`
  - `export function normCode(v: unknown): string | null`
  - `export function kindKey(collection: Collection, data: Record<string, any>): string`
  - `export function matchBooking(incoming: { collection: Collection; data: Record<string, any> }, wallet: Saved[], used: Set<string>): Match`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/functions/bookingMerge.test.ts
import { normCode, kindKey, matchBooking, type Saved } from '../../functions/src/bookingMerge';

const res = (id: string, d: Record<string, unknown>): Saved => ({ id, collection: 'reservations', data: d });
const pass = (id: string, d: Record<string, unknown>): Saved => ({ id, collection: 'boarding_passes', data: d });
const train = (extra: Record<string, unknown> = {}) => ({ type: 'activity', transitMode: 'train', title: 'RegioJet Prague → Budapest', checkIn: '2026-11-21', confirmationCode: 'RJ-88 21', fromPlace: 'Praha hl.n.', ...extra });

describe('normCode', () => {
  it('ignores case, spaces and dashes; too short is no code', () => {
    expect(normCode(' rj-88 21 ')).toBe('RJ8821');
    expect(normCode('AB')).toBeNull();
    expect(normCode(undefined)).toBeNull();
  });
});

describe('kindKey', () => {
  it('hotel and airbnb are one kind (stays); trains are transit; flights are flights', () => {
    expect(kindKey('reservations', { type: 'hotel' })).toBe('stay');
    expect(kindKey('reservations', { type: 'airbnb' })).toBe('stay');
    expect(kindKey('reservations', { type: 'activity', transitMode: 'train' })).toBe('transit');
    expect(kindKey('reservations', { type: 'restaurant' })).toBe('restaurant');
    expect(kindKey('boarding_passes', {})).toBe('flight');
  });
});

describe('matchBooking', () => {
  it('sure: same kind, same code, same day', () => {
    const wallet = [res('r1', train())];
    expect(matchBooking({ collection: 'reservations', data: train({ confirmationCode: 'rj8821' }) }, wallet, new Set())).toEqual({ kind: 'sure', id: 'r1' });
  });
  it('same code, different day is a different booking (one order code for outbound and return)', () => {
    const wallet = [res('r1', train())];
    expect(matchBooking({ collection: 'reservations', data: train({ checkIn: '2026-11-24' }) }, wallet, new Set()).kind).toBe('new');
  });
  it('stays: same code with overlapping dates is sure', () => {
    const wallet = [res('h1', { type: 'hotel', title: 'Hotel Sacher', checkIn: '2026-11-24', checkOut: '2026-11-26', confirmationCode: '4471-2290' })];
    const incoming = { type: 'airbnb', title: 'Sacher Wien', checkIn: '2026-11-24', checkOut: '2026-11-27', confirmationCode: '44712290' };
    expect(matchBooking({ collection: 'reservations', data: incoming }, wallet, new Set())).toEqual({ kind: 'sure', id: 'h1' });
  });
  it('different codes are never the same booking', () => {
    const wallet = [res('r1', train())];
    expect(matchBooking({ collection: 'reservations', data: train({ confirmationCode: 'ZZ9999' }) }, wallet, new Set()).kind).toBe('new');
  });
  it('probably: same kind, same day, a shared name word, and no code on one side', () => {
    const wallet = [res('h1', { type: 'hotel', title: 'Parliament Hotel Budapest', checkIn: '2026-11-21', confirmationCode: '' })];
    const incoming = { type: 'hotel', title: 'Parliament Boutique', checkIn: '2026-11-21', confirmationCode: 'BK123456' };
    expect(matchBooking({ collection: 'reservations', data: incoming }, wallet, new Set())).toEqual({ kind: 'probably', id: 'h1' });
  });
  it('probably needs a shared name word or the same city', () => {
    const wallet = [res('h1', { type: 'hotel', title: 'Hotel Sacher', checkIn: '2026-11-21', placeCity: 'Vienna' })];
    expect(matchBooking({ collection: 'reservations', data: { type: 'hotel', title: 'Moods Charles Bridge', checkIn: '2026-11-21', placeCity: 'Prague' } }, wallet, new Set()).kind).toBe('new');
    expect(matchBooking({ collection: 'reservations', data: { type: 'hotel', title: 'Different Name', checkIn: '2026-11-21', placeCity: 'Wien' } }, wallet, new Set()).kind).toBe('probably');
  });
  it('kinds are kept apart', () => {
    const wallet = [res('x', { type: 'restaurant', title: 'Lokál', checkIn: '2026-11-21', confirmationCode: 'ABC123' })];
    expect(matchBooking({ collection: 'reservations', data: train({ confirmationCode: 'ABC123' }) }, wallet, new Set()).kind).toBe('new');
  });
  it('flights: same flight number within 18 h', () => {
    const wallet = [pass('p1', { flightNumber: 'KL 1357', departureTime: '2026-11-17T15:10:00Z' })];
    expect(matchBooking({ collection: 'boarding_passes', data: { flightNumber: 'kl1357', departureTime: '2026-11-17T20:00:00Z' } }, wallet, new Set())).toEqual({ kind: 'sure', id: 'p1' });
    expect(matchBooking({ collection: 'boarding_passes', data: { flightNumber: 'KL1357', departureTime: '2026-11-19T15:10:00Z' } }, wallet, new Set()).kind).toBe('new');
  });
  it('each saved booking is matched once (two legs in one email)', () => {
    const wallet = [res('r1', train())];
    const used = new Set<string>();
    expect(matchBooking({ collection: 'reservations', data: train() }, wallet, used)).toEqual({ kind: 'sure', id: 'r1' });
    used.add('r1');
    expect(matchBooking({ collection: 'reservations', data: train() }, wallet, used).kind).toBe('new');
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/functions/bookingMerge.test.ts`
Expected: FAIL, "Cannot find module '../../functions/src/bookingMerge'".

- [ ] **Step 3: Implement**

```ts
// functions/src/bookingMerge.ts
import { foldName } from './bookingMatch';

/**
 * Smart import (spec docs/superpowers/specs/2026-12-11-getting-bookings-in-design.md): is an incoming booking one
 * already in the wallet, and what may change on it. The trust rules: merge only when sure; fill blanks; apply changes
 * with history; never overwrite the person's own edits; never delete. Pure — no firebase-admin.
 */
export type Collection = 'boarding_passes' | 'reservations';
export interface Saved { id: string; collection: Collection; data: Record<string, any> }
export type Match = { kind: 'sure'; id: string } | { kind: 'probably'; id: string } | { kind: 'new' };

const DAY_MS = 86_400_000;
const STOP = new Set(['hotel', 'hotels', 'apartment', 'apartments', 'stay', 'the', 'and', 'train', 'reservation', 'booking', 'your', 'with', 'from', 'room', 'suite', 'boutique']);

export function normCode(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return s.length >= 4 ? s : null;
}

export function kindKey(collection: Collection, data: Record<string, any>): string {
  if (collection === 'boarding_passes') return 'flight';
  if (data.transitMode) return 'transit';
  if (data.type === 'hotel' || data.type === 'airbnb') return 'stay';
  return String(data.type ?? 'activity');
}

const normFlight = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const words = (s: unknown) => new Set(String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)));
const shareWord = (a: unknown, b: unknown) => { const wa = words(a); for (const w of words(b)) if (wa.has(w)) return true; return false; };
const sameCity = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && !!a && !!b && foldName(a) === foldName(b);
const dayNo = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY_MS) : null);

/** Same day for one-time bookings; overlapping nights for stays. */
function sameWhen(kind: string, a: Record<string, any>, b: Record<string, any>): boolean {
  const a1 = dayNo(a.checkIn); const b1 = dayNo(b.checkIn);
  if (a1 == null || b1 == null) return false;
  if (kind !== 'stay') return a1 === b1;
  const a2 = dayNo(a.checkOut) ?? a1 + 1; const b2 = dayNo(b.checkOut) ?? b1 + 1;
  return a1 < b2 && b1 < a2;
}

export function matchBooking(incoming: { collection: Collection; data: Record<string, any> }, wallet: Saved[], used: Set<string>): Match {
  const candidates = wallet.filter((s) => s.collection === incoming.collection && !used.has(s.id));
  if (incoming.collection === 'boarding_passes') {
    const fn = normFlight(incoming.data.flightNumber);
    const ms = Date.parse(incoming.data.departureTime ?? '');
    if (!fn || !Number.isFinite(ms)) return { kind: 'new' };
    const hit = candidates.find((s) => normFlight(s.data.flightNumber) === fn && Math.abs(Date.parse(s.data.departureTime ?? '') - ms) <= 18 * 3_600_000);
    return hit ? { kind: 'sure', id: hit.id } : { kind: 'new' };
  }
  const kind = kindKey('reservations', incoming.data);
  const code = normCode(incoming.data.confirmationCode);
  const sameKind = candidates.filter((s) => kindKey('reservations', s.data) === kind && sameWhen(kind, s.data, incoming.data));
  if (code) {
    const sure = sameKind.find((s) => normCode(s.data.confirmationCode) === code);
    if (sure) return { kind: 'sure', id: sure.id };
  }
  const probably = sameKind.find((s) => {
    const other = normCode(s.data.confirmationCode);
    if (code && other && code !== other) return false; // two codes that differ: two bookings
    return shareWord(s.data.title, incoming.data.title) || sameCity(s.data.placeCity, incoming.data.placeCity);
  });
  return probably ? { kind: 'probably', id: probably.id } : { kind: 'new' };
}
```

- [ ] **Step 4: Run tests**

Run: `npx jest __tests__/functions/bookingMerge.test.ts`
Expected: PASS (all).

- [ ] **Step 5: Commit**

```bash
git add functions/src/bookingMerge.ts __tests__/functions/bookingMerge.test.ts
git commit -m "feat(import): match an incoming booking to the wallet — sure by code + day, probably without a code"
```

---

### Task 2: Server: what an import may change (pure)

**Files:**
- Modify: `functions/src/bookingMerge.ts` (append)
- Test: `__tests__/functions/bookingMerge.test.ts` (append)

**Interfaces:**
- Consumes: Task 1's `Collection`.
- Produces:
  - `export type Source = 'email' | 'calendar'`
  - `export type EmailKind = 'confirmation' | 'reminder' | 'change' | 'cancellation'`
  - `export interface FieldChange { field: string; from: unknown; to: unknown }`
  - `export interface HistoryEntry { atMs: number; sentAtMs: number; source: Source; changes: FieldChange[]; undone?: boolean }`
  - `export interface MergeResult { update: Record<string, unknown>; filled: FieldChange[]; changed: FieldChange[]; suggested: string[]; cancelled: boolean; stale: boolean }`
  - `export const MERGE_FIELDS: Record<Collection, string[]>`
  - `export function mergeWrite(collection: Collection, existing: Record<string, any>, incoming: Record<string, any>, o: { source: Source; emailKind: EmailKind; sentAtMs: number; nowMs: number }): MergeResult`
  - `export const HISTORY_KEEP = 20`

- [ ] **Step 1: Write the failing tests** (append)

```ts
import { mergeWrite, HISTORY_KEEP } from '../../functions/src/bookingMerge';

describe('mergeWrite (the trust rules)', () => {
  const o = { source: 'email' as const, emailKind: 'reminder' as const, sentAtMs: 2000, nowMs: 3000 };
  const saved = { title: 'RegioJet', confirmationCode: 'RJ8821', checkIn: '2026-11-21', departureLocalTime: '09:19', lastImportSentAtMs: 1000 };

  it('fills a blank and records it', () => {
    const r = mergeWrite('reservations', saved, { seat: '12A', departureLocalTime: '09:19' }, o);
    expect(r.filled).toEqual([{ field: 'seat', from: null, to: '12A' }]);
    expect(r.changed).toEqual([]);
    expect(r.update).toMatchObject({ seat: '12A', lastImportSentAtMs: 2000 });
    expect((r.update.importHistory as any[])[0]).toEqual({ atMs: 3000, sentAtMs: 2000, source: 'email', changes: [{ field: 'seat', from: null, to: '12A' }] });
  });
  it('applies a changed value and records old → new', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '09:49' }, o);
    expect(r.changed).toEqual([{ field: 'departureLocalTime', from: '09:19', to: '09:49' }]);
    expect(r.update.departureLocalTime).toBe('09:49');
  });
  it('an email sent before the last one applied changes nothing', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '08:00', seat: '1A' }, { ...o, sentAtMs: 500 });
    expect(r).toMatchObject({ stale: true, update: {}, filled: [], changed: [] });
  });
  it('a field the person edited becomes a suggestion, never overwritten', () => {
    const r = mergeWrite('reservations', { ...saved, userEdited: ['departureLocalTime'] }, { departureLocalTime: '09:49' }, o);
    expect(r.changed).toEqual([]);
    expect(r.suggested).toEqual(['departureLocalTime']);
    expect(r.update.importSuggestions).toEqual({ departureLocalTime: '09:49' });
    expect(r.update.departureLocalTime).toBeUndefined();
  });
  it('user-edited blank becomes a suggestion (they cleared it on purpose)', () => {
    const r = mergeWrite('reservations', { ...saved, userEdited: ['seat'] }, { seat: '12A' }, o);
    expect(r.filled).toEqual([]);
    expect(r.update.importSuggestions).toEqual({ seat: '12A' });
  });
  it('a cancellation marks it cancelled and changes nothing else', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '10:00' }, { ...o, emailKind: 'cancellation' });
    expect(r.cancelled).toBe(true);
    expect(r.update).toEqual({ cancelledByImport: { sentAtMs: 2000 }, lastImportSentAtMs: 2000 });
  });
  it('a later confirmation clears an earlier cancellation', () => {
    const r = mergeWrite('reservations', { ...saved, cancelledByImport: { sentAtMs: 1500 } }, {}, { ...o, emailKind: 'change' });
    expect(r.update.cancelledByImport).toBeNull();
  });
  it('the calendar only fills blanks', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '09:49', seat: '3C' }, { ...o, source: 'calendar' });
    expect(r.changed).toEqual([]);
    expect(r.filled.map((f) => f.field)).toEqual(['seat']);
  });
  it('identical email changes nothing (no history entry)', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '09:19', confirmationCode: 'RJ8821' }, o);
    expect(r.filled).toEqual([]);
    expect(r.changed).toEqual([]);
    expect(r.update).toEqual({ lastImportSentAtMs: 2000 });
  });
  it('only whitelisted fields: never the owner, trip link, title or type', () => {
    const r = mergeWrite('reservations', saved, { ownerUid: 'x', tripId: 't9', title: 'Other', type: 'hotel', notes: 'n' }, o);
    expect(r.update).toEqual({ lastImportSentAtMs: 2000 });
  });
  it('a suggestion that now matches the saved value is cleared', () => {
    const r = mergeWrite('reservations', { ...saved, importSuggestions: { departureLocalTime: '09:19' } }, { seat: '9B' }, o);
    expect(r.update.importSuggestions).toEqual({});
  });
  it('history keeps the newest 20', () => {
    const old = Array.from({ length: 25 }, (_, i) => ({ atMs: i, sentAtMs: i, source: 'email', changes: [] }));
    const r = mergeWrite('reservations', { ...saved, importHistory: old }, { seat: '1A' }, o);
    expect((r.update.importHistory as any[]).length).toBe(HISTORY_KEEP);
    expect((r.update.importHistory as any[])[0].atMs).toBe(3000);
  });
  it('boarding passes: gate and seat change, flight number never', () => {
    const r = mergeWrite('boarding_passes', { flightNumber: 'KL1357', gate: 'D8' }, { flightNumber: 'KL9999', gate: 'D12', seat: '14C' }, o);
    expect(r.changed).toEqual([{ field: 'gate', from: 'D8', to: 'D12' }]);
    expect(r.filled).toEqual([{ field: 'seat', from: null, to: '14C' }]);
    expect(r.update.flightNumber).toBeUndefined();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/functions/bookingMerge.test.ts -t mergeWrite`
Expected: FAIL, "mergeWrite is not a function".

- [ ] **Step 3: Implement** (append to `functions/src/bookingMerge.ts`)

```ts
export type Source = 'email' | 'calendar';
export type EmailKind = 'confirmation' | 'reminder' | 'change' | 'cancellation';
export interface FieldChange { field: string; from: unknown; to: unknown }
export interface HistoryEntry { atMs: number; sentAtMs: number; source: Source; changes: FieldChange[]; undone?: boolean }
export interface MergeResult { update: Record<string, unknown>; filled: FieldChange[]; changed: FieldChange[]; suggested: string[]; cancelled: boolean; stale: boolean }

export const HISTORY_KEEP = 20;

/** What an import may set — never owner, trip link, title, type, status or Wallet state. */
export const MERGE_FIELDS: Record<Collection, string[]> = {
  boarding_passes: ['airline', 'origin', 'originCity', 'destination', 'destinationCity', 'departureTime', 'arrivalTime',
    'seat', 'boardingGroup', 'gate', 'terminal', 'localDate', 'placeCity', 'placeCountryCode', 'originCountryCode'],
  reservations: ['confirmationCode', 'checkIn', 'checkOut', 'address', 'time', 'placeCity', 'placeCountryCode', 'operator',
    'fromPlace', 'toPlace', 'departureLocalTime', 'arrivalLocalTime', 'seat', 'originCity', 'originCountryCode'],
};

const empty = (v: unknown) => v === undefined || v === null || v === '';

export function mergeWrite(
  collection: Collection, existing: Record<string, any>, incoming: Record<string, any>,
  o: { source: Source; emailKind: EmailKind; sentAtMs: number; nowMs: number },
): MergeResult {
  const out: MergeResult = { update: {}, filled: [], changed: [], suggested: [], cancelled: false, stale: false };
  const last = typeof existing.lastImportSentAtMs === 'number' ? existing.lastImportSentAtMs : -Infinity;
  if (o.sentAtMs < last) return { ...out, stale: true };
  out.update.lastImportSentAtMs = Math.max(o.sentAtMs, Number.isFinite(last) ? last : o.sentAtMs);

  if (o.emailKind === 'cancellation') {
    if (o.source !== 'email') return out;
    out.update.cancelledByImport = { sentAtMs: o.sentAtMs };
    out.cancelled = true;
    return out;
  }
  if (existing.cancelledByImport && o.source === 'email' && o.sentAtMs > (existing.cancelledByImport.sentAtMs ?? 0)) {
    out.update.cancelledByImport = null;
  }

  const edited = new Set<string>(Array.isArray(existing.userEdited) ? existing.userEdited : []);
  const suggestions: Record<string, unknown> = { ...(existing.importSuggestions ?? {}) };
  let suggestionsTouched = false;
  for (const field of MERGE_FIELDS[collection]) {
    const to = incoming[field];
    if (empty(to)) continue;
    const from = existing[field];
    if (from === to) continue;
    if (edited.has(field)) {
      suggestions[field] = to; suggestionsTouched = true; out.suggested.push(field);
      continue;
    }
    if (empty(from)) {
      out.update[field] = to; out.filled.push({ field, from: null, to });
    } else if (o.source === 'email') {
      out.update[field] = to; out.changed.push({ field, from, to });
    }
  }
  // A suggestion the booking now already holds is settled.
  for (const k of Object.keys(suggestions)) {
    const now = k in out.update ? out.update[k] : existing[k];
    if (now === suggestions[k] && !out.suggested.includes(k)) { delete suggestions[k]; suggestionsTouched = true; }
  }
  if (suggestionsTouched) out.update.importSuggestions = suggestions;

  const changes = [...out.filled, ...out.changed];
  if (changes.length) {
    const entry: HistoryEntry = { atMs: o.nowMs, sentAtMs: o.sentAtMs, source: o.source, changes };
    const prior = Array.isArray(existing.importHistory) ? existing.importHistory : [];
    out.update.importHistory = [entry, ...prior].slice(0, HISTORY_KEEP);
  }
  return out;
}
```

- [ ] **Step 4: Run tests**

Run: `npx jest __tests__/functions/bookingMerge.test.ts`
Expected: PASS (all).

- [ ] **Step 5: Commit**

```bash
git add functions/src/bookingMerge.ts __tests__/functions/bookingMerge.test.ts
git commit -m "feat(import): the trust rules as one pure merge — fill, change with history, suggestions, cancellation, stale"
```

---

### Task 3: Server: the email import uses Smart import

**Files:**
- Modify: `functions/src/emailImport.ts` (`WalletDoc` gains `emailKind`; `bookingsFromParse` reads it; add `importNotice`; remove `existingPassFor` and `emailPassUpdate` and their tests)
- Modify: `functions/src/emailImportFunctions.ts` (prompt line, sent time, match + merge per booking, push copy)
- Test: `__tests__/functions/emailImport.test.ts` (adjust and add)

**Interfaces:**
- Consumes: Tasks 1–2 (`matchBooking`, `mergeWrite`, `MergeResult`, `EmailKind`, `Saved`).
- Produces:
  - `WalletDoc` = `{ collection; data; title; emailKind: EmailKind }`
  - `export function importNotice(title: string, r: MergeResult | 'probably'): { title: string; body: string } | null`
  - `export const FIELD_LABELS: Record<string, string>`

- [ ] **Step 1: Write the failing tests** (in `__tests__/functions/emailImport.test.ts`)

Find the existing `existingPassFor` / `emailPassUpdate` describe blocks with `grep -n "existingPassFor\|emailPassUpdate" __tests__/functions/emailImport.test.ts`. Delete them, since Task 1's flight test covers that rule now. Remove the two names from the import line. Then add:

```ts
import { bookingsFromParse, importNotice } from '../../functions/src/emailImport';

describe('emailKind on parsed bookings', () => {
  const ctx = { uid: 'u1', emailImportId: 'e1', nowIso: '2026-12-11T00:00:00Z' };
  it('reads it per booking, defaulting to confirmation', () => {
    const docs = bookingsFromParse({ bookings: [
      { kind: 'reservation', reservationType: 'hotel', emailKind: 'cancellation', fields: { title: 'Hotel Sacher', checkIn: '2026-11-24' } },
      { kind: 'reservation', reservationType: 'hotel', fields: { title: 'Moods', checkIn: '2026-11-18' } },
      { kind: 'reservation', reservationType: 'hotel', emailKind: 'nonsense', fields: { title: 'X', checkIn: '2026-11-18' } },
    ] }, ctx);
    expect(docs.map((d) => d.emailKind)).toEqual(['cancellation', 'confirmation', 'confirmation']);
    expect(docs[0].data.emailKind).toBeUndefined(); // never stored on the booking
  });
});

describe('importNotice', () => {
  const base = { update: {}, filled: [], changed: [], suggested: [], cancelled: false, stale: false };
  it('a change: what changed, old → new', () => {
    expect(importNotice('Train to Vienna', { ...base, changed: [{ field: 'departureLocalTime', from: '09:19', to: '09:49' }] }))
      .toEqual({ title: 'Train to Vienna changed', body: 'Departure 09:19 → 09:49' });
  });
  it('filled blanks: what was added', () => {
    expect(importNotice('Train to Vienna', { ...base, filled: [{ field: 'seat', from: null, to: '12A' }, { field: 'departureLocalTime', from: null, to: '09:19' }] }))
      .toEqual({ title: 'Updated Train to Vienna', body: 'Added the seat and departure' });
  });
  it('a cancellation', () => {
    expect(importNotice('Hotel Sacher', { ...base, cancelled: true })).toEqual({ title: 'Booking cancelled', body: 'Hotel Sacher was cancelled, per your email' });
  });
  it('a suggestion only', () => {
    expect(importNotice('Hotel Sacher', { ...base, suggested: ['checkOut'] })).toEqual({ title: 'Hotel Sacher', body: 'Your email has a different check-out — tap to review' });
  });
  it('probably the same', () => {
    expect(importNotice('Hotel Sacher', 'probably')).toEqual({ title: 'Saved to your wallet', body: 'Hotel Sacher · it may already be in your wallet' });
  });
  it('nothing changed or stale: no notice', () => {
    expect(importNotice('Hotel Sacher', base)).toBeNull();
    expect(importNotice('Hotel Sacher', { ...base, stale: true })).toBeNull();
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/functions/emailImport.test.ts`
Expected: FAIL (`importNotice` is not a function; `emailKind` undefined).

- [ ] **Step 3: Implement in `functions/src/emailImport.ts`**

- At the top: `import type { EmailKind, MergeResult } from './bookingMerge';`
- `export type WalletDoc = { collection: 'boarding_passes' | 'reservations'; data: Record<string, unknown>; title: string; emailKind: EmailKind };`
- Inside `bookingsFromParse`'s loop, before the `if (kind === 'boarding_pass')`:
  ```ts
  const ek = (b as { emailKind?: unknown })?.emailKind;
  const emailKind: EmailKind = ek === 'reminder' || ek === 'change' || ek === 'cancellation' ? ek : 'confirmation';
  ```
  Add `emailKind` to both `out.push({ collection: …, title: …, emailKind, data: … })` objects, outside `data`.
- Delete `existingPassFor`, `EMAIL_REFRESHES` and `emailPassUpdate`.
- Append:

```ts
export const FIELD_LABELS: Record<string, string> = {
  departureLocalTime: 'departure', arrivalLocalTime: 'arrival', departureTime: 'departure', arrivalTime: 'arrival',
  checkIn: 'check-in', checkOut: 'check-out', time: 'time', seat: 'seat', gate: 'gate', terminal: 'terminal',
  boardingGroup: 'boarding group', address: 'address', confirmationCode: 'confirmation code', fromPlace: 'from station',
  toPlace: 'to station', operator: 'operator', airline: 'airline', origin: 'origin', destination: 'destination',
  originCity: 'origin city', destinationCity: 'destination city', placeCity: 'city', localDate: 'date',
  placeCountryCode: 'country', originCountryCode: 'country', 
};
const label = (f: string) => FIELD_LABELS[f] ?? f;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);
const shown = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(11, 16) : String(v));

/** One notification per updated booking (spec rule 2–5 copy); null when nothing worth telling happened. */
export function importNotice(title: string, r: MergeResult | 'probably'): { title: string; body: string } | null {
  if (r === 'probably') return { title: 'Saved to your wallet', body: `${title} · it may already be in your wallet` };
  if (r.stale) return null;
  if (r.cancelled) return { title: 'Booking cancelled', body: `${title} was cancelled, per your email` };
  if (r.changed.length) {
    const c = r.changed[0];
    return { title: `${title} changed`, body: `${cap(label(c.field))} ${shown(c.from)} → ${shown(c.to)}` };
  }
  if (r.filled.length) return { title: `Updated ${title}`, body: `Added the ${list(r.filled.map((f) => label(f.field)).filter((v, i, a) => a.indexOf(v) === i))}` };
  if (r.suggested.length) return { title, body: `Your email has a different ${label(r.suggested[0])} — tap to review` };
  return null;
}
```

- [ ] **Step 4: Wire it in `functions/src/emailImportFunctions.ts`**

**(a)** The import line: replace `existingPassFor, emailPassUpdate` with `importNotice`, and add:

```ts
import { matchBooking, mergeWrite, type Saved, type MergeResult } from './bookingMerge';
```

**(b)** The prompt: in `emailPrompt()`, after the line `formats above. At most ${MAX_BOOKINGS_PER_EMAIL}.`, add:

```
Add "emailKind" to every booking entry: "confirmation" (a new booking), "reminder" (a reminder or check-in email
about an existing booking), "change" (the booking was changed — new time, date, seat, room), or "cancellation"
(the booking was cancelled).
```

**(c)** The sent time: after `const mail = await simpleParser(rawMime);`, add:

```ts
const sentAtMs = mail.date instanceof Date && Number.isFinite(mail.date.getTime()) ? mail.date.getTime() : Date.now();
```

**(d)** Replace the whole block from `// A boarding pass for a flight already saved updates it` through the closing `});` of `const refs = docs.map(...)` with:

```ts
    // Smart import (bookingMerge.ts): a booking already in the wallet is updated by the trust rules, never duplicated.
    const wallet: Saved[] = [];
    for (const col of ['boarding_passes', 'reservations'] as const) {
      if (!docs.some((d) => d.collection === col)) continue;
      (await db.collection(col).where('ownerUid', '==', uid).get()).docs
        .forEach((s) => wallet.push({ id: s.id, collection: col, data: s.data() }));
    }
    const used = new Set<string>();
    const nowMs = Date.now();
    const updates: { ref: FirebaseFirestore.DocumentReference; d: typeof docs[number]; result: MergeResult }[] = [];
    const refs: { ref: FirebaseFirestore.DocumentReference; d: typeof docs[number]; probably: boolean }[] = [];
    for (const d of docs) {
      const m = matchBooking({ collection: d.collection, data: d.data }, wallet, used);
      if (m.kind === 'sure') {
        used.add(m.id);
        const saved = wallet.find((w) => w.id === m.id)!;
        const result = mergeWrite(d.collection, saved.data, d.data, { source: 'email', emailKind: d.emailKind, sentAtMs, nowMs });
        const ref = db.doc(`${d.collection}/${m.id}`);
        if (Object.keys(result.update).length) batch.update(ref, result.update);
        updates.push({ ref, d: { ...d, title: String(saved.data.title || saved.data.flightNumber || d.title) }, result });
        continue;
      }
      // A cancellation for a booking we don't have adds nothing (trust rule 5: imports never invent or delete).
      if (d.emailKind === 'cancellation') continue;
      const ref = db.collection(d.collection).doc();
      batch.set(ref, m.kind === 'probably' ? { ...d.data, possibleDuplicateOf: m.id } : d.data);
      if (m.kind === 'probably') used.add(m.id);
      refs.push({ ref, d, probably: m.kind === 'probably' });
    }
```

**(e)** The early exit: change `if (refs.length === 0 && loyalty.length === 0) {` to `if (refs.length === 0 && updates.length === 0 && loyalty.length === 0) {`.

**(f)** After `committed = true;`: trip matching stays `for (const { ref, d } of refs)` (new bookings only; updated bookings keep their link). `items` stays built from `refs` plus loyalty. Add the updated bookings to the log:

```ts
    const updatedItems = updates.map(({ ref, d }) => ({ kind: d.collection === 'boarding_passes' ? 'boarding_pass' : 'reservation', id: ref.id, title: d.title, updated: true }));
```

and log `items: [...items, ...updatedItems]`.

**(g)** The push. Insert right after the log call, before the single-loyalty branch:

```ts
    // One booking updated or saved-as-maybe, nothing else: say exactly what happened (importNotice), or stay quiet.
    if (loyalty.length === 0 && refs.length + updates.length === 1) {
      const one = updates[0] ?? null;
      const copy = one ? importNotice(one.d.title, one.result) : refs[0].probably ? importNotice(refs[0].d.title, 'probably') : null;
      const target = one ?? refs[0];
      if (copy || !one) {
        const finalCopy = copy ?? emailPushCopy(items, linkedTrip, asked);
        const isPass = target.d.collection === 'boarding_passes';
        await notifyUser(uid, {
          notification: isPass
            ? { type: 'email_import_pass', passId: target.ref.id, title: finalCopy.title, body: finalCopy.body }
            : { type: 'email_import_reservation', reservationId: target.ref.id, title: finalCopy.title, body: finalCopy.body },
          push: finalCopy,
        });
      }
      res.status(200).send('');
      return;
    }
```

The existing push code below stays for several bookings and for loyalty. Change its `refs.length === 0 ? …` count to `refs.length + updates.length === 0 ? …`, so an email that only updated several bookings says "Added N bookings…". Change `emailPushCopy(items, …)` to `emailPushCopy([...items, ...updatedItems], …)`.

- [ ] **Step 5: Build and run the tests**

Run: `cd functions && npm run build 2>&1 | tail -3 && cd .. && npx jest __tests__/functions/emailImport.test.ts __tests__/functions/bookingMerge.test.ts`
Expected: the build succeeds; tests PASS.

- [ ] **Step 6: Read-only check against the owner's wallet**

Create a scratch script, never committed, at `$SCRATCH/dup-check.cjs`. It initialises firebase-admin from `~/.config/supernova/service-account.json` and loads the owner's (`Dsmjg2lLzcVJfyRvPkv6bQyjRgS2`) passes and reservations as `Saved[]`. Then, for each booking, it runs `matchBooking` against all the others with `used` holding the booking's own id, and prints any sure / probably pairs, using `require('/Users/markolsen/Projects/Supernova/functions/lib/bookingMerge.js')`.

Run: `node $SCRATCH/dup-check.cjs`
Expected: a list of pairs. Record them in the ledger and judge each:
- true duplicates are what the owner deleted, or reminder copies;
- false pairs must be **none** among the 18 Christmas-trip bookings. If there's a false pair, fix the rule before going on.

- [ ] **Step 7: Full suite and commit**

Run: `npx jest 2>&1 | tail -4`
Expected: all suites pass.

```bash
git add functions/src/emailImport.ts functions/src/emailImportFunctions.ts __tests__/functions/emailImport.test.ts
git commit -m "feat(import): forwarded emails update the booking they're about — no duplicates; one notice saying what changed"
```

---

### Task 4: Server: merge two bookings (callable)

**Files:**
- Modify: `functions/src/bookingMerge.ts` (append `combineBookings`)
- Create: `functions/src/bookingMergeFunctions.ts`
- Modify: `functions/src/index.ts` (export)
- Test: `__tests__/functions/bookingMerge.test.ts` (append)

**Interfaces:**
- Consumes: Task 2's `MERGE_FIELDS`, `HISTORY_KEEP`.
- Produces:
  - `export function pickKeeper(a: Record<string, any>, b: Record<string, any>): 'a' | 'b'`
  - `export function combineBookings(collection: Collection, keep: Record<string, any>, drop: Record<string, any>): Record<string, unknown>`
  - callable `mergeBookings({ kind: 'boarding_pass' | 'reservation', keepId: string, dropId: string }) → { keptId: string }`

- [ ] **Step 1: Write the failing tests** (append)

```ts
import { combineBookings, pickKeeper } from '../../functions/src/bookingMerge';

describe('combineBookings', () => {
  it('fills the kept booking’s blanks from the other, never overwrites', () => {
    const u = combineBookings('reservations', { confirmationCode: 'AB1234', seat: '' }, { confirmationCode: 'ZZ9999', seat: '4B', address: 'Main St' });
    expect(u).toMatchObject({ seat: '4B', address: 'Main St' });
    expect(u.confirmationCode).toBeUndefined();
  });
  it('keeps the trip link when the kept one had none, and clears the duplicate marker', () => {
    const u = combineBookings('reservations', { possibleDuplicateOf: 'x' }, { tripId: 't1', tripLink: 'auto' });
    expect(u).toMatchObject({ tripId: 't1', tripLink: 'auto', possibleDuplicateOf: null });
  });
  it('combines histories, newest first, capped', () => {
    const u = combineBookings('reservations', { importHistory: [{ atMs: 5 }] }, { importHistory: [{ atMs: 9 }, { atMs: 1 }] });
    expect((u.importHistory as { atMs: number }[]).map((h) => h.atMs)).toEqual([9, 5, 1]);
  });
});

describe('pickKeeper', () => {
  it('keeps the one with more filled fields', () => {
    expect(pickKeeper({ seat: '1', address: 'x' }, { seat: '1' })).toBe('a');
    expect(pickKeeper({}, { seat: '1' })).toBe('b');
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/functions/bookingMerge.test.ts -t combineBookings`
Expected: FAIL.

- [ ] **Step 3: Implement** (append to `functions/src/bookingMerge.ts`)

```ts
const filledCount = (d: Record<string, any>) => Object.values(d).filter((v) => !empty(v)).length;

/** Which of two bookings survives a merge: the one with more filled in (ties: the first). */
export function pickKeeper(a: Record<string, any>, b: Record<string, any>): 'a' | 'b' {
  return filledCount(b) > filledCount(a) ? 'b' : 'a';
}

/** The kept booking's update when merging: blanks filled from the other (no overwrites), trip link kept, histories joined. */
export function combineBookings(collection: Collection, keep: Record<string, any>, drop: Record<string, any>): Record<string, unknown> {
  const u: Record<string, unknown> = {};
  for (const f of MERGE_FIELDS[collection]) if (empty(keep[f]) && !empty(drop[f])) u[f] = drop[f];
  if (empty(keep.tripId) && !empty(drop.tripId)) { u.tripId = drop.tripId; u.tripLink = drop.tripLink ?? 'manual'; }
  const hist = [...(keep.importHistory ?? []), ...(drop.importHistory ?? [])].sort((x: any, y: any) => (y.atMs ?? 0) - (x.atMs ?? 0));
  if (hist.length) u.importHistory = hist.slice(0, HISTORY_KEEP);
  u.possibleDuplicateOf = null;
  return u;
}
```

```ts
// functions/src/bookingMergeFunctions.ts
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { combineBookings } from './bookingMerge';

const db = admin.firestore();
const COLS = { boarding_pass: 'boarding_passes', reservation: 'reservations' } as const;

/**
 * Merge two of the caller's bookings (spec "Merge"): the kept one takes the other's blanks, trip link and history; the
 * other is deleted — its shared copy, itinerary stop and calendar entry go with it through the existing delete triggers.
 */
export const mergeBookings = onCall({ region: 'us-central1' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { kind, keepId, dropId } = (request.data ?? {}) as { kind?: string; keepId?: string; dropId?: string };
  const col = kind === 'boarding_pass' || kind === 'reservation' ? COLS[kind] : null;
  if (!col || typeof keepId !== 'string' || typeof dropId !== 'string' || keepId === dropId) throw new HttpsError('invalid-argument', 'Bad merge.');
  const keepRef = db.doc(`${col}/${keepId}`);
  const dropRef = db.doc(`${col}/${dropId}`);
  await db.runTransaction(async (tx) => {
    const [k, d] = await Promise.all([tx.get(keepRef), tx.get(dropRef)]);
    if (!k.exists || !d.exists) throw new HttpsError('not-found', 'One of those bookings is gone.');
    if (k.get('ownerUid') !== uid || d.get('ownerUid') !== uid) throw new HttpsError('permission-denied', 'Not your booking.');
    tx.update(keepRef, combineBookings(col, k.data()!, d.data()!));
    tx.delete(dropRef);
  });
  return { keptId: keepId };
});
```

In `functions/src/index.ts`, beside the booking exports: `export { mergeBookings } from './bookingMergeFunctions';`

- [ ] **Step 4: Build, tests, commit**

Run: `cd functions && npm run build 2>&1 | tail -2 && cd .. && npx jest __tests__/functions/bookingMerge.test.ts`
Expected: build OK; PASS.

```bash
git add functions/src/bookingMerge.ts functions/src/bookingMergeFunctions.ts functions/src/index.ts __tests__/functions/bookingMerge.test.ts
git commit -m "feat(import): mergeBookings — keep one, fill its blanks from the other, delete the other"
```

---

### Task 5: App: import history, Undo, suggestions and edited fields (pure)

**Files:**
- Create: `utils/importHistory.ts`
- Modify: `types/index.ts` (`Reservation` and `BoardingPass` gain the new optional fields)
- Test: `__tests__/utils/importHistory.test.ts`

**Interfaces:**
- Produces:
  - `export interface ImportChange { field: string; from: unknown; to: unknown }`
  - `export interface ImportEntry { atMs: number; sentAtMs: number; source: 'email' | 'calendar'; changes: ImportChange[]; undone?: boolean }`
  - `export function importedLine(b: { importHistory?: ImportEntry[] }): string | null` ("Updated from your email on Nov 20")
  - `export function undoPatch(b: { importHistory?: ImportEntry[] }, index: number): Record<string, unknown> | null`. `null` values mean "delete this field"; the caller maps them to `deleteField()`.
  - `export function suggestionRows(b: { importSuggestions?: Record<string, unknown> }): { field: string; label: string; value: string }[]`
  - `export function applySuggestionPatch(b: { importSuggestions?: Record<string, unknown> }, field: string): Record<string, unknown>`
  - `export function dismissSuggestionPatch(b: { importSuggestions?: Record<string, unknown> }, field: string): Record<string, unknown>`
  - `export function editedFields(existing: Record<string, unknown>, next: Record<string, unknown>, fields: string[]): string[]`
  - `export function changeLine(c: ImportChange): string`
  - `export const IMPORT_FIELD_LABELS: Record<string, string>` (mirror of the server's `FIELD_LABELS`)

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/utils/importHistory.test.ts
import { importedLine, undoPatch, suggestionRows, applySuggestionPatch, dismissSuggestionPatch, editedFields, changeLine } from '@/utils/importHistory';

const entry = (over: Record<string, unknown> = {}) => ({ atMs: Date.UTC(2026, 10, 20, 12), sentAtMs: 1, source: 'email' as const, changes: [{ field: 'departureLocalTime', from: '09:19', to: '09:49' }], ...over });

describe('importedLine', () => {
  it('says when the newest import updated it', () => {
    expect(importedLine({ importHistory: [entry()] })).toBe('Updated from your email on Nov 20');
    expect(importedLine({ importHistory: [entry({ source: 'calendar' })] })).toBe('Updated from your calendar on Nov 20');
    expect(importedLine({})).toBeNull();
  });
});

describe('undoPatch', () => {
  it('undo restores only that change and marks it undone', () => {
    const b = { importHistory: [entry(), entry({ changes: [{ field: 'seat', from: null, to: '12A' }] })] };
    const p = undoPatch(b, 1)!;
    expect(p.seat).toBeNull(); // was blank → delete
    expect(p.departureLocalTime).toBeUndefined();
    expect((p.importHistory as any[])[1].undone).toBe(true);
    expect((p.importHistory as any[])[0].undone).toBeUndefined();
  });
  it('an undone entry cannot be undone again', () => {
    expect(undoPatch({ importHistory: [entry({ undone: true })] }, 0)).toBeNull();
  });
});

describe('suggestions', () => {
  const b = { importSuggestions: { departureLocalTime: '09:49', checkOut: '2026-11-27' } };
  it('lists them with labels', () => {
    expect(suggestionRows(b)).toEqual([
      { field: 'departureLocalTime', label: 'departure', value: '09:49' },
      { field: 'checkOut', label: 'check-out', value: 'Nov 27' },
    ]);
  });
  it('Use it writes the value and drops the suggestion', () => {
    expect(applySuggestionPatch(b, 'departureLocalTime')).toEqual({ departureLocalTime: '09:49', importSuggestions: { checkOut: '2026-11-27' } });
  });
  it('dismiss drops it only', () => {
    expect(dismissSuggestionPatch(b, 'checkOut')).toEqual({ importSuggestions: { departureLocalTime: '09:49' } });
  });
});

describe('editedFields', () => {
  it('names the fields the person changed, including ones they cleared', () => {
    expect(editedFields({ seat: '12A', time: '19:00', address: 'x' }, { seat: '14C', time: '19:00', address: '' }, ['seat', 'time', 'address']))
      .toEqual(['seat', 'address']);
  });
});

describe('changeLine', () => {
  it('reads like the notice', () => {
    expect(changeLine({ field: 'departureLocalTime', from: '09:19', to: '09:49' })).toBe('Departure 09:19 → 09:49');
    expect(changeLine({ field: 'seat', from: null, to: '12A' })).toBe('Added seat 12A');
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/utils/importHistory.test.ts`
Expected: FAIL, "Cannot find module".

- [ ] **Step 3: Implement**

```ts
// utils/importHistory.ts
/**
 * Smart import on the phone (spec 2026-12-11-getting-bookings-in-design.md): the "Updated from your email" line, the
 * change history with Undo, the email's suggestions for fields the person edited, and which fields an edit touched.
 * Pure. IMPORT_FIELD_LABELS mirrors functions/src/emailImport.ts FIELD_LABELS (separate TS projects).
 */
export interface ImportChange { field: string; from: unknown; to: unknown }
export interface ImportEntry { atMs: number; sentAtMs: number; source: 'email' | 'calendar'; changes: ImportChange[]; undone?: boolean }

export const IMPORT_FIELD_LABELS: Record<string, string> = {
  departureLocalTime: 'departure', arrivalLocalTime: 'arrival', departureTime: 'departure', arrivalTime: 'arrival',
  checkIn: 'check-in', checkOut: 'check-out', time: 'time', seat: 'seat', gate: 'gate', terminal: 'terminal',
  boardingGroup: 'boarding group', address: 'address', confirmationCode: 'confirmation code', fromPlace: 'from station',
  toPlace: 'to station', operator: 'operator', airline: 'airline', origin: 'origin', destination: 'destination',
  originCity: 'origin city', destinationCity: 'destination city', placeCity: 'city', localDate: 'date',
  placeCountryCode: 'country', originCountryCode: 'country',
};
const label = (f: string) => IMPORT_FIELD_LABELS[f] ?? f;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shown(v: unknown): string {
  if (typeof v !== 'string') return String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const [, m, d] = v.split('-').map(Number); return `${MONTHS[m - 1]} ${d}`; }
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(11, 16);
  return v;
}

export function importedLine(b: { importHistory?: ImportEntry[] }): string | null {
  const e = b.importHistory?.[0];
  if (!e) return null;
  const d = new Date(e.atMs);
  return `Updated from your ${e.source === 'calendar' ? 'calendar' : 'email'} on ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function changeLine(c: ImportChange): string {
  return c.from == null || c.from === '' ? `Added ${label(c.field)} ${shown(c.to)}` : `${cap(label(c.field))} ${shown(c.from)} → ${shown(c.to)}`;
}

export function undoPatch(b: { importHistory?: ImportEntry[] }, index: number): Record<string, unknown> | null {
  const hist = b.importHistory ?? [];
  const e = hist[index];
  if (!e || e.undone) return null;
  const patch: Record<string, unknown> = {};
  for (const c of e.changes) patch[c.field] = c.from == null || c.from === '' ? null : c.from;
  patch.importHistory = hist.map((h, i) => (i === index ? { ...h, undone: true } : h));
  return patch;
}

export function suggestionRows(b: { importSuggestions?: Record<string, unknown> }): { field: string; label: string; value: string }[] {
  return Object.entries(b.importSuggestions ?? {}).map(([field, v]) => ({ field, label: label(field), value: shown(v) }));
}

const without = (s: Record<string, unknown> | undefined, field: string) => { const n = { ...(s ?? {}) }; delete n[field]; return n; };

export function applySuggestionPatch(b: { importSuggestions?: Record<string, unknown> }, field: string): Record<string, unknown> {
  return { [field]: b.importSuggestions?.[field], importSuggestions: without(b.importSuggestions, field) };
}

export function dismissSuggestionPatch(b: { importSuggestions?: Record<string, unknown> }, field: string): Record<string, unknown> {
  return { importSuggestions: without(b.importSuggestions, field) };
}

const norm = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
export function editedFields(existing: Record<string, unknown>, next: Record<string, unknown>, fields: string[]): string[] {
  return fields.filter((f) => norm(existing[f]) !== norm(next[f]));
}
```

In `types/index.ts`, add to **both** `BoardingPass` and `Reservation`, before their closing brace:

```ts
  /** Smart import (spec 2026-12-11): newest first, ≤ 20. */
  importHistory?: { atMs: number; sentAtMs: number; source: 'email' | 'calendar'; changes: { field: string; from: unknown; to: unknown }[]; undone?: boolean }[];
  lastImportSentAtMs?: number;
  /** The email's value for fields the person edited by hand (never overwritten): "The email says … · Use it". */
  importSuggestions?: Record<string, unknown>;
  /** Saved by an import that looked like this booking but couldn't be sure: "Merge / Keep both". */
  possibleDuplicateOf?: string | null;
  cancelledByImport?: { sentAtMs: number } | null;
  /** Fields the person edited by hand — imports suggest instead of overwriting them. */
  userEdited?: string[];
```

- [ ] **Step 4: Run tests, type-check, commit**

Run: `npx jest __tests__/utils/importHistory.test.ts && npx tsc --noEmit -p . 2>&1 | grep -E "importHistory|types/index" | head`
Expected: PASS; no type errors.

```bash
git add utils/importHistory.ts types/index.ts __tests__/utils/importHistory.test.ts
git commit -m "feat(wallet): import history, Undo, suggestions and edited-field rules (pure)"
```

---

### Task 6: App: duplicates already in the wallet (pure)

**Files:**
- Create: `utils/bookingDuplicates.ts`
- Test: `__tests__/utils/bookingDuplicates.test.ts`

**Interfaces:**
- Produces:
  - `export interface DupBooking { id: string; kind: 'boarding_pass' | 'reservation'; data: Record<string, any> }`
  - `export interface DupPair { kind: 'boarding_pass' | 'reservation'; a: string; b: string; sure: boolean; key: string }`
  - `export function duplicatePairs(passes: DupBooking[], reservations: DupBooking[], dismissed: Set<string>): DupPair[]`
  - `export const pairKey = (a: string, b: string) => string` (order-independent)

This mirrors the server's `matchBooking` rule (functions/src/bookingMerge.ts). The two are separate TypeScript projects, so the rule is copied, and these tests pin the same cases.

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/utils/bookingDuplicates.test.ts
import { duplicatePairs, pairKey } from '@/utils/bookingDuplicates';

const r = (id: string, d: Record<string, unknown>) => ({ id, kind: 'reservation' as const, data: d });
const p = (id: string, d: Record<string, unknown>) => ({ id, kind: 'boarding_pass' as const, data: d });

describe('duplicatePairs', () => {
  it('two reservations with the same code on the same day are a sure pair', () => {
    const out = duplicatePairs([], [r('a', { type: 'hotel', title: 'Sacher', checkIn: '2026-11-24', confirmationCode: '4471-2290' }), r('b', { type: 'hotel', title: 'Hotel Sacher Wien', checkIn: '2026-11-24', confirmationCode: '44712290' })], new Set());
    expect(out).toEqual([{ kind: 'reservation', a: 'a', b: 'b', sure: true, key: pairKey('a', 'b') }]);
  });
  it('same code, different day (outbound and return train) is not a pair', () => {
    expect(duplicatePairs([], [r('a', { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2026-11-21', confirmationCode: 'RJ8821' }), r('b', { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2026-11-24', confirmationCode: 'RJ8821' })], new Set())).toEqual([]);
  });
  it('same flight within 18 h is a sure pair', () => {
    expect(duplicatePairs([p('x', { flightNumber: 'KL 1357', departureTime: '2026-11-17T15:10:00Z' }), p('y', { flightNumber: 'KL1357', departureTime: '2026-11-17T15:10:00Z' })], [], new Set()))
      .toEqual([{ kind: 'boarding_pass', a: 'x', b: 'y', sure: true, key: pairKey('x', 'y') }]);
  });
  it('a probable pair is flagged as not sure; a dismissed pair is hidden', () => {
    const list = [r('a', { type: 'hotel', title: 'Parliament Hotel', checkIn: '2026-11-21' }), r('b', { type: 'hotel', title: 'Parliament Boutique', checkIn: '2026-11-21', confirmationCode: 'BK1234' })];
    expect(duplicatePairs([], list, new Set())[0].sure).toBe(false);
    expect(duplicatePairs([], list, new Set([pairKey('b', 'a')]))).toEqual([]);
  });
  it('each booking appears in at most one pair', () => {
    const t = (id: string) => r(id, { type: 'restaurant', title: 'Lokál', checkIn: '2026-11-20', confirmationCode: 'LOK1234' });
    expect(duplicatePairs([], [t('a'), t('b'), t('c')], new Set())).toHaveLength(1);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/utils/bookingDuplicates.test.ts`
Expected: FAIL, "Cannot find module".

- [ ] **Step 3: Implement**

```ts
// utils/bookingDuplicates.ts
// City names fold like the server's (functions/src/bookingMatch.ts foldName + aliases) — the app has no copy.
const CITY_ALIASES: Record<string, string> = { roma: 'rome', munchen: 'munich', lisboa: 'lisbon', firenze: 'florence', venezia: 'venice', milano: 'milan', napoli: 'naples', praha: 'prague', wien: 'vienna', koln: 'cologne', bruxelles: 'brussels', brussel: 'brussels', kobenhavn: 'copenhagen', warszawa: 'warsaw', athina: 'athens', sevilla: 'seville' };
const foldName = (s: string) => { const f = s.split(',')[0].normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim(); return CITY_ALIASES[f] ?? f; };

/**
 * Duplicates already in a wallet (spec 2026-12-11, trust rule 1), found on the phone from bookings it has loaded — no
 * server reads. Mirrors functions/src/bookingMerge.ts matchBooking (separate TS projects; keep both in step).
 */
export interface DupBooking { id: string; kind: 'boarding_pass' | 'reservation'; data: Record<string, any> }
export interface DupPair { kind: 'boarding_pass' | 'reservation'; a: string; b: string; sure: boolean; key: string }

export const pairKey = (a: string, b: string) => [a, b].sort().join('|');

const DAY_MS = 86_400_000;
const STOP = new Set(['hotel', 'hotels', 'apartment', 'apartments', 'stay', 'the', 'and', 'train', 'reservation', 'booking', 'your', 'with', 'from', 'room', 'suite', 'boutique']);
const normCode = (v: unknown) => { if (typeof v !== 'string') return null; const s = v.toUpperCase().replace(/[^A-Z0-9]/g, ''); return s.length >= 4 ? s : null; };
const normFlight = (s: unknown) => String(s ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const kindKey = (d: Record<string, any>) => (d.transitMode ? 'transit' : d.type === 'hotel' || d.type === 'airbnb' ? 'stay' : String(d.type ?? 'activity'));
const words = (s: unknown) => new Set(String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((w) => w.length >= 4 && !STOP.has(w)));
const shareWord = (a: unknown, b: unknown) => { const wa = words(a); for (const w of words(b)) if (wa.has(w)) return true; return false; };
const sameCity = (a: unknown, b: unknown) => typeof a === 'string' && typeof b === 'string' && !!a && !!b && foldName(a) === foldName(b);
const dayNo = (d: unknown) => (typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? Math.floor(Date.parse(`${d}T00:00:00Z`) / DAY_MS) : null);
function sameWhen(kind: string, a: Record<string, any>, b: Record<string, any>): boolean {
  const a1 = dayNo(a.checkIn); const b1 = dayNo(b.checkIn);
  if (a1 == null || b1 == null) return false;
  if (kind !== 'stay') return a1 === b1;
  const a2 = dayNo(a.checkOut) ?? a1 + 1; const b2 = dayNo(b.checkOut) ?? b1 + 1;
  return a1 < b2 && b1 < a2;
}

function compare(x: DupBooking, y: DupBooking): 'sure' | 'probably' | null {
  if (x.kind !== y.kind) return null;
  if (x.kind === 'boarding_pass') {
    const fn = normFlight(x.data.flightNumber);
    return fn && fn === normFlight(y.data.flightNumber)
      && Math.abs(Date.parse(x.data.departureTime ?? '') - Date.parse(y.data.departureTime ?? '')) <= 18 * 3_600_000 ? 'sure' : null;
  }
  const kind = kindKey(x.data);
  if (kind !== kindKey(y.data) || !sameWhen(kind, x.data, y.data)) return null;
  const cx = normCode(x.data.confirmationCode); const cy = normCode(y.data.confirmationCode);
  if (cx && cy) return cx === cy ? 'sure' : null;
  return shareWord(x.data.title, y.data.title) || sameCity(x.data.placeCity, y.data.placeCity) ? 'probably' : null;
}

export function duplicatePairs(passes: DupBooking[], reservations: DupBooking[], dismissed: Set<string>): DupPair[] {
  const out: DupPair[] = [];
  const taken = new Set<string>();
  for (const list of [passes, reservations]) {
    for (let i = 0; i < list.length; i++) {
      for (let j = i + 1; j < list.length; j++) {
        const x = list[i]; const y = list[j];
        if (taken.has(x.id) || taken.has(y.id) || dismissed.has(pairKey(x.id, y.id))) continue;
        const c = compare(x, y);
        if (!c) continue;
        out.push({ kind: x.kind, a: x.id, b: y.id, sure: c === 'sure', key: pairKey(x.id, y.id) });
        taken.add(x.id); taken.add(y.id);
      }
    }
  }
  return out;
}
```

- [ ] **Step 4: Run tests, commit**

Run: `npx jest __tests__/utils/bookingDuplicates.test.ts`
Expected: PASS.

```bash
git add utils/bookingDuplicates.ts __tests__/utils/bookingDuplicates.test.ts
git commit -m "feat(wallet): find duplicate bookings already in the wallet (mirror of the server rule)"
```

---

### Task 7: App: banners, history and duplicate review

**Files:**
- Create: `services/bookingMerge.ts` (callable wrapper)
- Create: `components/wallet/ImportBanners.tsx` (suggestions, cancelled, possible duplicate: one component used by both detail screens)
- Create: `components/wallet/ImportHistorySheet.tsx`
- Create: `components/wallet/DuplicateReview.tsx` (wallet banner + sheet)
- Modify: `app/(wallet)/reservation/[id].tsx`, `app/(wallet)/boarding-pass/[id].tsx` (show the line + banners)
- Modify: `app/(wallet)/reservation/add.tsx`, `app/(wallet)/boarding-pass/add.tsx` (record `userEdited`)
- Modify: `app/(wallet)/index.tsx` (duplicate review banner)

**Interfaces:**
- Consumes: Task 5 (`importedLine`, `undoPatch`, `suggestionRows`, `applySuggestionPatch`, `dismissSuggestionPatch`, `editedFields`, `changeLine`, `ImportEntry`); Task 6 (`duplicatePairs`, `pairKey`, `DupPair`); Task 4 (callable `mergeBookings`).
- Produces:
  - `export async function mergeBookings(kind: 'boarding_pass' | 'reservation', keepId: string, dropId: string): Promise<void>`
  - `export function ImportBanners(p: { kind: 'boarding_pass' | 'reservation'; booking: Reservation | BoardingPass; onUpdate: (patch: Record<string, unknown>) => void; onRemove: () => void; onOpenOther: (id: string) => void; onMerge: (otherId: string) => void }): JSX.Element | null`
  - `export function ImportHistorySheet(p: { visible: boolean; history: ImportEntry[]; onUndo: (index: number) => void; onClose: () => void }): JSX.Element`
  - `export function DuplicateReview(p: { pairs: DupPair[]; titleFor: (kind: DupPair['kind'], id: string) => string; onMerge: (pair: DupPair) => void; onKeepBoth: (pair: DupPair) => void }): JSX.Element | null`

- [ ] **Step 1: The callable wrapper**

```ts
// services/bookingMerge.ts
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase';

/** Keep one booking and fold the other into it (functions/src/bookingMergeFunctions.ts). Keeps the one with more filled in. */
export async function mergeBookings(kind: 'boarding_pass' | 'reservation', keepId: string, dropId: string): Promise<void> {
  await httpsCallable(functions, 'mergeBookings')({ kind, keepId, dropId });
}
```

- [ ] **Step 2: `components/wallet/ImportBanners.tsx`**

```tsx
import React, { useCallback } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Copy, Prohibit, EnvelopeSimple, X } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { suggestionRows, applySuggestionPatch, dismissSuggestionPatch } from '@/utils/importHistory';
import { BorderRadius, Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';
import type { BoardingPass, Reservation } from '@/types';

/**
 * Smart import's banners on a booking (spec 2026-12-11, trust rules 1, 4, 5): the email's value for a field the
 * person edited ("The email says … · Use it"), a cancellation ("Remove / Keep") and a possible duplicate
 * ("Merge / Keep both"). Nothing changes without a tap.
 */
export function ImportBanners({ booking, onUpdate, onRemove, onOpenOther, onMerge }: {
  kind: 'boarding_pass' | 'reservation'; booking: Reservation | BoardingPass;
  onUpdate: (patch: Record<string, unknown>) => void; onRemove: () => void; onOpenOther: (id: string) => void; onMerge: (otherId: string) => void;
}) {
  const { colors } = useTheme();
  const tap = useCallback((fn: () => void) => () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); fn(); }, []);
  const rows = suggestionRows(booking);
  const cancelled = booking.cancelledByImport;
  const dup = booking.possibleDuplicateOf;
  if (!rows.length && !cancelled && !dup) return null;
  const card = [styles.card, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }];
  const btn = (labelText: string, onPress: () => void, primary = false) => (
    <TouchableOpacity onPress={tap(onPress)} style={[styles.btn, primary && { backgroundColor: colors.text.primary }]} accessibilityRole="button">
      <Text style={[styles.btnText, { color: primary ? colors.background.primary : colors.text.primary }]}>{labelText}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={styles.wrap}>
      {cancelled ? (
        <View style={card}>
          <View style={styles.head}><Prohibit size={18} color={colors.text.secondary} weight="duotone" />
            <Text style={[styles.title, { color: colors.text.primary }]}>
              Cancelled, per your email on {new Date(cancelled.sentAtMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            </Text></View>
          <View style={styles.actions}>{btn('Remove', onRemove, true)}{btn('Keep', () => onUpdate({ cancelledByImport: null }))}</View>
        </View>
      ) : null}
      {dup ? (
        <View style={card}>
          <View style={styles.head}><Copy size={18} color={colors.text.secondary} weight="duotone" />
            <Text style={[styles.title, { color: colors.text.primary }]}>This looks like a booking you already have</Text></View>
          <View style={styles.actions}>
            {btn('Merge', () => onMerge(dup), true)}
            {btn('Keep both', () => onUpdate({ possibleDuplicateOf: null }))}
            {btn('See the other', () => onOpenOther(dup))}
          </View>
        </View>
      ) : null}
      {rows.map((r) => (
        <View key={r.field} style={card}>
          <View style={styles.head}>
            <EnvelopeSimple size={18} color={colors.text.secondary} weight="duotone" />
            <Text style={[styles.title, { color: colors.text.primary }]}>The email says {r.label} {r.value}</Text>
            <TouchableOpacity onPress={tap(() => onUpdate(dismissSuggestionPatch(booking, r.field)))} style={styles.close} accessibilityLabel={`Dismiss the email's ${r.label}`}>
              <X size={14} color={colors.text.tertiary} weight="bold" />
            </TouchableOpacity>
          </View>
          <View style={styles.actions}>{btn('Use it', () => onUpdate(applySuggestionPatch(booking, r.field)), true)}</View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing['3'] },
  card: { borderRadius: BorderRadius.xl, borderWidth: StyleSheet.hairlineWidth, padding: Spacing['4'], gap: Spacing['3'] },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'] },
  title: { flex: 1, fontSize: FontSize.base, fontWeight: FontWeight.medium },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -12, marginRight: -12 },
  actions: { flexDirection: 'row', gap: Spacing['2'], flexWrap: 'wrap' },
  btn: { minHeight: 44, paddingHorizontal: Spacing['4'], borderRadius: BorderRadius.full, justifyContent: 'center' },
  btnText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
});
```


- [ ] **Step 3: `components/wallet/ImportHistorySheet.tsx`**

```tsx
import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { X } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { changeLine, type ImportEntry } from '@/utils/importHistory';
import { Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';

/** What emails changed on a booking, newest first, each change undoable (spec trust rule 3). */
export function ImportHistorySheet({ visible, history, onUndo, onClose }: { visible: boolean; history: ImportEntry[]; onUndo: (index: number) => void; onClose: () => void }) {
  const { colors } = useTheme();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">What changed</Text>
          <TouchableOpacity onPress={onClose} style={styles.close} accessibilityLabel="Close"><X size={20} color={colors.text.secondary} weight="bold" /></TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          {history.map((e, i) => (
            <View key={`${e.atMs}-${i}`} style={[styles.row, { borderColor: colors.background.cardBorder }]}>
              <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>
                {`FROM YOUR ${e.source === 'calendar' ? 'CALENDAR' : 'EMAIL'} · ${new Date(e.sentAtMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }).toUpperCase()}`}
              </Text>
              {e.changes.map((c) => (
                <Text key={c.field} style={[styles.change, { color: e.undone ? colors.text.tertiary : colors.text.primary }, e.undone && styles.struck]}>{changeLine(c)}</Text>
              ))}
              {e.undone ? <Text style={[styles.undone, { color: colors.text.tertiary }]}>Undone</Text> : (
                <TouchableOpacity onPress={() => onUndo(i)} style={styles.undo} accessibilityRole="button" accessibilityLabel="Undo this change">
                  <Text style={[styles.undoText, { color: colors.brand.purple }]}>Undo</Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20 },
  title: { flex: 1, fontSize: 22, fontWeight: '600', letterSpacing: -0.4 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, gap: Spacing['4'] },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: Spacing['4'], gap: 6 },
  eyebrow: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
  change: { fontSize: FontSize.base },
  struck: { textDecorationLine: 'line-through' },
  undo: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  undoText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
  undone: { fontSize: FontSize.sm },
});
```

- [ ] **Step 4: Wire into the two detail screens**

In `app/(wallet)/reservation/[id].tsx` and `app/(wallet)/boarding-pass/[id].tsx`:
- Read each file first (`sed -n 1,80p`) to find the loaded booking variable and the update/delete mutations. The reservation screen uses `useReservations()`: `updateReservation`, `deleteReservation`. The pass screen uses `useBoardingPasses()`: `updatePass`, `deletePass`.
- Add, below the title block:

```tsx
const [historyOpen, setHistoryOpen] = useState(false);
const toFirestore = (patch: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null && k !== 'cancelledByImport' && k !== 'possibleDuplicateOf' ? deleteField() : v]));
const handleImportUpdate = useCallback((patch: Record<string, unknown>) => {
  updateReservation.mutate({ id: reservation.id, ...toFirestore(patch) } as never);
}, [reservation?.id, updateReservation]);
const line = reservation ? importedLine(reservation) : null;
```

and in the JSX, under the title:

```tsx
{line ? (
  <TouchableOpacity onPress={() => setHistoryOpen(true)} accessibilityRole="button" style={{ minHeight: 44, justifyContent: 'center' }}>
    <Text style={{ fontSize: 13, color: colors.text.tertiary }}>{line} · See changes</Text>
  </TouchableOpacity>
) : null}
<ImportBanners
  kind="reservation"
  booking={reservation}
  onUpdate={handleImportUpdate}
  onRemove={handleDelete /* the screen's existing delete-with-confirm handler */}
  onOpenOther={(otherId) => router.push(`/(wallet)/reservation/${otherId}`)}
  onMerge={(otherId) => mergeBookings('reservation', otherId, reservation.id).then(() => router.replace(`/(wallet)/reservation/${otherId}`)).catch(() => Alert.alert("We couldn't merge those", 'Check your connection and try again.'))}
/>
<ImportHistorySheet
  visible={historyOpen}
  history={reservation.importHistory ?? []}
  onUndo={(i) => { const p = undoPatch(reservation, i); if (p) handleImportUpdate(p); }}
  onClose={() => setHistoryOpen(false)}
/>
```

The pass screen is the same, with `kind="boarding_pass"`, `updatePass`, `pass`, and the `/(wallet)/boarding-pass/` routes.
- **Merge:** keeps the *other* booking and drops this one, then opens the kept one.
- **Delete handler:** if the screen has no named delete handler, use the existing delete button's `onPress` function.

- [ ] **Step 5: Record `userEdited` in the edit forms**

In `app/(wallet)/reservation/add.tsx`, inside `if (isEditMode && id) {`, after `editFields` is built:

```ts
const changed = existing
  ? editedFields(existing as unknown as Record<string, unknown>,
      Object.fromEntries(Object.entries(editFields).map(([k, v]) => [k, typeof v === 'string' || typeof v === 'number' ? v : ''])),
      ['confirmationCode', 'checkIn', 'checkOut', 'address', 'time', 'fromPlace', 'toPlace', 'departureLocalTime', 'arrivalLocalTime', 'seat', 'operator'])
  : [];
if (changed.length) editFields.userEdited = arrayUnion(...changed);
```

Import `arrayUnion` from `firebase/firestore` and `editedFields` from `@/utils/importHistory`. A `deleteField()` sentinel maps to `''`, so a cleared field counts as edited.

In `app/(wallet)/boarding-pass/add.tsx`, do the same with fields `['seat', 'gate', 'terminal', 'departureTime', 'origin', 'destination', 'originCity', 'destinationCity']`, comparing `editFields` against the loaded pass (`existing` or that screen's equivalent, found with `grep -n "boardingPasses.find" "app/(wallet)/boarding-pass/add.tsx"`).

- [ ] **Step 6: `components/wallet/DuplicateReview.tsx` + wallet wiring**

```tsx
import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Copy, X } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import type { DupPair } from '@/utils/bookingDuplicates';
import { BorderRadius, Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';

/** "2 bookings look like duplicates · Review" (spec): each pair Merge or Keep both. Nothing merges without a tap. */
export function DuplicateReview({ pairs, titleFor, onMerge, onKeepBoth }: {
  pairs: DupPair[]; titleFor: (kind: DupPair['kind'], id: string) => string; onMerge: (pair: DupPair) => void; onKeepBoth: (pair: DupPair) => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  if (!pairs.length) return null;
  return (
    <>
      <TouchableOpacity
        onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setOpen(true); }}
        style={[styles.banner, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }]}
        accessibilityRole="button"
      >
        <Copy size={18} color={colors.text.secondary} weight="duotone" />
        <Text style={[styles.bannerText, { color: colors.text.primary }]}>
          {pairs.length === 1 ? '2 bookings look like duplicates' : `${pairs.length} pairs of bookings look like duplicates`}
        </Text>
        <Text style={[styles.review, { color: colors.brand.purple }]}>Review</Text>
      </TouchableOpacity>
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">Possible duplicates</Text>
            <TouchableOpacity onPress={() => setOpen(false)} style={styles.close} accessibilityLabel="Close"><X size={20} color={colors.text.secondary} weight="bold" /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            {pairs.map((p) => (
              <View key={p.key} style={[styles.card, { backgroundColor: colors.background.card }]}>
                <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>{p.sure ? 'SAME CONFIRMATION' : 'LOOKS ALIKE'}</Text>
                <Text style={[styles.name, { color: colors.text.primary }]}>{titleFor(p.kind, p.a)}</Text>
                <Text style={[styles.name, { color: colors.text.primary }]}>{titleFor(p.kind, p.b)}</Text>
                <View style={styles.actions}>
                  <TouchableOpacity onPress={() => onMerge(p)} style={[styles.btn, { backgroundColor: colors.text.primary }]} accessibilityRole="button">
                    <Text style={[styles.btnText, { color: colors.background.primary }]}>Merge</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => onKeepBoth(p)} style={styles.btn} accessibilityRole="button">
                    <Text style={[styles.btnText, { color: colors.text.primary }]}>Keep both</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], minHeight: 48, paddingHorizontal: Spacing['4'], borderRadius: BorderRadius.xl, borderWidth: StyleSheet.hairlineWidth, marginHorizontal: 20, marginBottom: Spacing['4'] },
  bannerText: { flex: 1, fontSize: FontSize.sm, fontWeight: FontWeight.medium },
  review: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20 },
  title: { flex: 1, fontSize: 22, fontWeight: '600', letterSpacing: -0.4 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, gap: Spacing['4'] },
  card: { borderRadius: BorderRadius.xl, padding: Spacing['4'], gap: 6 },
  eyebrow: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
  name: { fontSize: FontSize.base },
  actions: { flexDirection: 'row', gap: Spacing['2'], marginTop: Spacing['2'] },
  btn: { minHeight: 44, paddingHorizontal: Spacing['4'], borderRadius: BorderRadius.full, justifyContent: 'center' },
  btnText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
});
```

In `app/(wallet)/index.tsx`, read the file first to find where `boardingPasses` and `reservations` are loaded. Then:

```tsx
const uid = useAuthStore((s) => s.user?.uid ?? '');
const [dismissedPairs, setDismissedPairs] = useState<Set<string>>(new Set());
useEffect(() => {
  AsyncStorage.getItem(`dupDismissed:${uid}`).then((v) => setDismissedPairs(new Set(v ? JSON.parse(v) : []))).catch(() => {});
}, [uid]);
const pairs = useMemo(() => duplicatePairs(
  boardingPasses.map((b) => ({ id: b.id, kind: 'boarding_pass' as const, data: b as never })),
  reservations.map((r) => ({ id: r.id, kind: 'reservation' as const, data: r as never })),
  dismissedPairs,
), [boardingPasses, reservations, dismissedPairs]);
const titleFor = useCallback((kind: 'boarding_pass' | 'reservation', id: string) => {
  const b = kind === 'boarding_pass' ? boardingPasses.find((x) => x.id === id) : reservations.find((x) => x.id === id);
  if (!b) return '';
  return kind === 'boarding_pass' ? `${(b as BoardingPass).flightNumber} · ${(b as BoardingPass).origin} → ${(b as BoardingPass).destination}` : (b as Reservation).title;
}, [boardingPasses, reservations]);
const handleKeepBoth = useCallback((p: DupPair) => {
  const next = new Set(dismissedPairs); next.add(p.key); setDismissedPairs(next);
  AsyncStorage.setItem(`dupDismissed:${uid}`, JSON.stringify([...next])).catch(() => {});
}, [dismissedPairs, uid]);
const queryClient = useQueryClient();
const handleMerge = useCallback(async (p: DupPair) => {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
  const list = p.kind === 'boarding_pass' ? boardingPasses : reservations;
  const a = list.find((x) => x.id === p.a); const b = list.find((x) => x.id === p.b);
  if (!a || !b) return;
  const filled = (o: object) => Object.values(o).filter((v) => v !== undefined && v !== null && v !== '').length;
  const [keep, drop] = filled(b) > filled(a) ? [p.b, p.a] : [p.a, p.b];
  try {
    await mergeBookings(p.kind, keep, drop);
    queryClient.invalidateQueries({ queryKey: [p.kind === 'boarding_pass' ? 'boardingPasses' : 'reservations'] });
  } catch {
    Alert.alert("We couldn't merge those", 'Check your connection and try again.');
  }
}, [boardingPasses, reservations, queryClient]);
```

Render `<DuplicateReview pairs={pairs} titleFor={titleFor} onMerge={handleMerge} onKeepBoth={handleKeepBoth} />` at the top of the wallet's content, below the header. The query keys must match those in `hooks/useBoardingPasses.ts` / `hooks/useReservations.ts` (`grep -n "queryKey" hooks/useBoardingPasses.ts hooks/useReservations.ts`).

- [ ] **Step 7: Type-check, lint, full suite, commit**

Run: `npx tsc --noEmit -p . 2>&1 | grep -E "wallet|ImportBanners|ImportHistory|DuplicateReview|bookingMerge" | head`
Expected: no errors in the touched files.

Run: `npx eslint "app/(wallet)" components/wallet utils/importHistory.ts utils/bookingDuplicates.ts services/bookingMerge.ts 2>&1 | tail -5`
Expected: no new errors.

Run: `npx jest 2>&1 | tail -4`
Expected: all suites pass.

```bash
git add services/bookingMerge.ts components/wallet/ImportBanners.tsx components/wallet/ImportHistorySheet.tsx components/wallet/DuplicateReview.tsx "app/(wallet)"
git commit -m "feat(wallet): 'Updated from your email' with Undo, email suggestions, cancellations, and duplicate review with Merge"
```

---

### Task 8: Docs

**Files:**
- Modify: `CLAUDE.md` (Email import bullet: Smart import)
- Modify: `hosting/privacy.html` (one sentence)

- [ ] **Step 1: CLAUDE.md**

At the end of the **Email import** bullet (it ends with `…cd cloudflare/email-inbound && npx wrangler secret put INBOUND_SECRET)`), append:

```
. **Smart import** (spec `docs/superpowers/specs/2026-12-11-getting-bookings-in-design.md`; pure `functions/src/bookingMerge.ts`, callable `mergeBookings` in `bookingMergeFunctions.ts`; app `utils/importHistory.ts`, `utils/bookingDuplicates.ts` (mirror of the match rule), `components/wallet/ImportBanners`, `ImportHistorySheet`, `DuplicateReview`) — a forwarded email for a booking already in the wallet **updates it, never duplicates it**: sure = same kind + same confirmation code + same day (stays: overlapping dates; flights: same flight number ≤ 18 h — one order code covers outbound and return trains, so the day matters); probably-the-same (no code on one side) is saved with `possibleDuplicateOf` → Merge / Keep both. Blanks fill automatically, changes apply with `importHistory` (old → new, the email's sent time) and Undo, an older email changes nothing (`lastImportSentAtMs`), fields in `userEdited` (set by the edit forms) become `importSuggestions` ("The email says … · Use it"), a cancellation sets `cancelledByImport` (Remove / Keep) — imports never delete. The prompt adds `emailKind` (confirmation | reminder | change | cancellation). Notices reuse `email_import_pass` / `_reservation` (`importNotice`); an email that changes nothing sends no push
```

- [ ] **Step 2: Privacy policy**

Run: `grep -n "forward" hosting/privacy.html | head -5` to find the email-import paragraph, and add after its last sentence:

```html
 When a forwarded email is about a booking already in your wallet, we update that booking instead of adding a copy, keep a short history of what changed (so you can undo it), and never delete a booking because of an email.
```

- [ ] **Step 3: Commit**

```bash
git add CLAUDE.md hosting/privacy.html
git commit -m "docs: smart import (CLAUDE.md, privacy policy)"
```

---

## Self-review notes

- **Spec coverage:**

  | Spec item | Task |
  |---|---|
  | Trust rules 1–6 | 1–2, with rule 6 pinned by test for the next plan |
  | Prompt `emailKind`, sent time | 3 |
  | Matching replaces `existingPassFor` | 3 |
  | One notice per email | 3 |
  | Merge callable | 4 |
  | History, Undo | 5 + 7 |
  | Suggestions, cancelled, possibly-the-same banners | 7 |
  | Duplicate review | 6 + 7 |
  | `userEdited` | 5 + 7 |
  | Docs | 8 |
  | Find my bookings | separate plan |

- **Ruling (plan-level): notification types.** The spec names a new type `email_import_update`. The plan reuses `email_import_pass` / `email_import_reservation`.
  - Why: they already open the booking, and older apps route them, whereas an unknown type falls back to the notifications list.
  - Cost if wrong: none functionally; only the in-app list's type label.
- **Ruling (plan-level): sure needs the same day.** The spec's rule 1 says "same kind + same code". The plan adds "and the same day (stays: overlapping dates)".
  - Why: RegioJet and other rail sellers put an outbound and a return leg under one order code. Without the day, the return would merge into the outbound: a wrong merge, worse than a duplicate.
  - Cost if wrong: a changed-date email with the same code saves as "probably the same" instead of updating, and the person taps Merge.
- **Ruling (plan-level): a cancellation for a booking not in the wallet is ignored.** Nothing is saved, matching "imports never invent or delete".
