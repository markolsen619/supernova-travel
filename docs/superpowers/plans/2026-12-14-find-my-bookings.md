# Find My Bookings Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** One tap fills the wallet from the travel events Gmail and Apple Mail already put in the phone's calendar (flights, trains, stays, reservations), through Smart import's matching, so nothing is duplicated and calendar data only fills blanks.

**Architecture:**
- **Phone:**
  - It reads upcoming events (`expo-calendar`, read only) and keeps only travel-looking ones, never Supernova's own subscribed calendar. That rule lives in pure `utils/calendarBookings.ts`.
  - It sends only those events to a new callable, `importCalendarBookings`.
- **Server:**
  - **Gates:** AI consent (purpose `calendar`, consent version 5), Pro, and 3 runs a day.
  - **Reading:** one Gemini call turns events into bookings with the existing booking shape (`bookingsFromParse`).
  - **Writing:** they go through `planImport` with `source: 'calendar'`, so trust rule 6 applies (fill blanks only, never change or cancel), in the same per-person transaction as email.
- **Free accounts:** they see the count of travel events found on the phone, with no AI call, and the paywall.
- **Repeat runs:** an optional daily re-check when the app opens sends only events not sent before.

**Tech Stack:** Expo SDK 54 (`expo-calendar`, a native module, so a store build), Firebase Functions v2, Gemini (`GEMINI_MODEL`), TanStack Query, Jest (pure tests).

**Spec:** `docs/superpowers/specs/2026-12-11-getting-bookings-in-design.md`, section "Find my bookings (calendar)". Smart import (already on main) is the matching it relies on.

## Global Constraints

**What leaves the phone:**
- Only **upcoming** (now to 12 months ahead), **travel-looking** events, at most **60** per run.
- Only these fields: title, start, end, all-day flag, location, notes (≤ 2,000 characters), plus the event id.
- **Never** Supernova's own calendar (title "Supernova trips", or events whose title or notes carry `supernovatravel` or `supernova-a2125`).
- **Never** any other event.
- The calendar is **read, never written**.

**Gates and limits:**
- **Consent:** AI consent purpose `calendar` needs consent version **5**. `AI_CONSENT_VERSION` → 5 in `functions/src/aiConsent.ts` **and** `utils/aiConsent.ts`. Other purposes keep their minimums.
- **Pro:** Pro only on the server. On the phone, a free account sees "Found N travel bookings in your calendar · Unlock with Pro" (the phone's own count, no server call) and the paywall.
- **Rate:** ≤ **3 runs a day** per person, in `usage_quotas/{uid}/calendarImports/{YYYY-MM-DD}`, claimed in a transaction before the AI call.
- **Cost:** about $0.002 a run.

**Writing:**
- Calendar bookings are written with `source: 'calendar'` through `planImport`, so trust rule 6 applies (only blanks fill; never a change, never a cancellation).
- New bookings are linked to trips with the existing `matchOne`.

**Permissions:**
- iOS `NSCalendarsFullAccessUsageDescription`: "Supernova reads upcoming travel in your calendar — flights, trains and hotels — to fill your wallet."
- Android `READ_CALENDAR` only. `WRITE_CALENDAR` and reminders permissions are blocked.

**Repeat runs:**
- A switch, **"Check my calendar for new bookings"**: on after the first successful run, at most once a day on app open, only with permission granted.
- Events already sent are remembered per account on the phone (`calendarSent:{uid}`, event id + last modified).

**Repo rules:**
- Server deploy, the store build and the merge need the owner's OK.
- Unit-tested functions code imports no firebase-admin.
- UI follows CLAUDE.md (`useTheme`, Phosphor icons, sentence case, ≥ 44 pt targets, haptics, one primary action, full empty states).

## Review Focus

1. **Supernova's own subscribed calendar is never read back** into the wallet. It holds every trip day and booking and would re-import the app's own data. Pinned in Task 1 (`skips Supernova's calendar and our events`).
2. **The same event on a second run is not sent again**; a moved event (new last-modified) is. Pinned in Task 1 (`already sent`, `edited since`).
3. **A calendar booking never changes or cancels a saved one**, even when the calendar's time differs. Pinned in Task 2 (`calendar import only fills`).
4. **More than 6 bookings in one run** are all kept: the email path caps at 6, the calendar at 30. Pinned in Task 2 (`maxBookings`).
5. **A free account never triggers an AI call:** the count comes from the phone. The server refuses free accounts anyway. Pinned in Task 3 (`refuses free accounts before any cost`, pure gate test).

---

### Task 1: Phone: which events are travel (pure)

**Files:**
- Create: `utils/calendarBookings.ts`
- Test: `__tests__/utils/calendarBookings.test.ts`

**Interfaces:**
- Produces:
  - `export interface CalEvent { id: string; calendarId: string; title: string; startDate: string; endDate: string; allDay: boolean; location?: string | null; notes?: string | null; lastModifiedDate?: string | null }`
  - `export interface CalCalendar { id: string; title: string; source?: { name?: string } | null }`
  - `export interface SentEvent { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null; notes: string | null }`
  - `export const MAX_EVENTS = 60`
  - `export function isOurCalendar(c: CalCalendar): boolean`
  - `export function looksLikeTravel(e: CalEvent): boolean`
  - `export function sentKey(e: CalEvent): string` (`${id}|${lastModifiedDate ?? startDate}`)
  - `export function pickTravelEvents(events: CalEvent[], calendars: CalCalendar[], nowMs: number, alreadySent: Set<string>): { send: SentEvent[]; keys: string[]; travelCount: number }`
  - `export function findSummary(r: { added: number; updated: number; unchanged: number }): string`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/utils/calendarBookings.test.ts
import { isOurCalendar, looksLikeTravel, sentKey, pickTravelEvents, findSummary, MAX_EVENTS, type CalEvent } from '@/utils/calendarBookings';

const NOW = Date.UTC(2026, 11, 14);
const ev = (id: string, title: string, over: Partial<CalEvent> = {}): CalEvent => ({
  id, calendarId: 'home', title, startDate: '2027-02-22T09:00:00.000Z', endDate: '2027-02-22T11:00:00.000Z', allDay: false, ...over,
});
const cals = [{ id: 'home', title: 'Home' }, { id: 'sn', title: 'Supernova trips' }];

describe('isOurCalendar', () => {
  it('is Supernova\'s own subscribed calendar', () => {
    expect(isOurCalendar({ id: 'sn', title: 'Supernova trips' })).toBe(true);
    expect(isOurCalendar({ id: 'x', title: 'Home' })).toBe(false);
  });
});

describe('looksLikeTravel', () => {
  it('Gmail and Apple Mail travel titles', () => {
    for (const t of ['Flight to Amsterdam', 'Train to Vienna', 'Stay at Habyt Vienna', 'Reservation at Lokál', 'Ride reservation', 'Car rental at Hertz', 'Check-in: Hotel Sacher', 'KL 1357 AMS → PRG']) {
      expect(looksLikeTravel(ev('1', t))).toBe(true);
    }
  });
  it('an airport or station location counts', () => {
    expect(looksLikeTravel(ev('1', 'Pick up Kelly', { location: 'Václav Havel Airport Prague (PRG)' }))).toBe(true);
    expect(looksLikeTravel(ev('1', 'Meet', { location: 'Wien Hauptbahnhof' }))).toBe(true);
  });
  it('ordinary events do not', () => {
    for (const t of ['Dentist', 'Veterans Day', 'Black Friday', 'Team standup', 'Thanksgiving']) expect(looksLikeTravel(ev('1', t))).toBe(false);
  });
});

describe('pickTravelEvents', () => {
  it('skips Supernova\'s calendar and our events', () => {
    const out = pickTravelEvents([
      ev('a', 'Train to Vienna', { calendarId: 'sn' }),
      ev('b', 'RegioJet: Prague → Budapest (RJ 1033)', { notes: 'https://supernova-a2125.web.app/trip/x' }),
      ev('c', 'Train to Vienna'),
    ], cals, NOW, new Set());
    expect(out.send.map((e) => e.id)).toEqual(['c']);
  });
  it('only upcoming events, within 12 months', () => {
    const out = pickTravelEvents([
      ev('past', 'Flight to Amsterdam', { startDate: '2026-11-17T09:00:00.000Z', endDate: '2026-11-17T11:00:00.000Z' }),
      ev('far', 'Flight to Tokyo', { startDate: '2028-03-01T09:00:00.000Z', endDate: '2028-03-01T20:00:00.000Z' }),
      ev('ok', 'Flight to Mexico City'),
    ], cals, NOW, new Set());
    expect(out.send.map((e) => e.id)).toEqual(['ok']);
  });
  it('already sent events are not sent again; edited since → sent', () => {
    const e = ev('a', 'Train to Vienna', { lastModifiedDate: '2026-12-01T00:00:00.000Z' });
    expect(pickTravelEvents([e], cals, NOW, new Set([sentKey(e)])).send).toEqual([]);
    const edited = { ...e, lastModifiedDate: '2026-12-10T00:00:00.000Z' };
    expect(pickTravelEvents([edited], cals, NOW, new Set([sentKey(e)])).send).toHaveLength(1);
  });
  it('sends only the whitelisted fields, notes trimmed, and at most 60', () => {
    const many = Array.from({ length: 80 }, (_, i) => ev(`e${i}`, 'Train to Vienna', { notes: 'x'.repeat(3000) }));
    const out = pickTravelEvents(many, cals, NOW, new Set());
    expect(out.send).toHaveLength(MAX_EVENTS);
    expect(out.travelCount).toBe(80);
    expect(Object.keys(out.send[0]).sort()).toEqual(['allDay', 'end', 'id', 'location', 'notes', 'start', 'title']);
    expect(out.send[0].notes!.length).toBe(2000);
    expect(out.keys).toHaveLength(MAX_EVENTS);
  });
});

describe('findSummary', () => {
  it('reads like the result', () => {
    expect(findSummary({ added: 7, updated: 1, unchanged: 2 })).toBe('Added 7 bookings · 3 were already in your wallet');
    expect(findSummary({ added: 1, updated: 0, unchanged: 0 })).toBe('Added 1 booking');
    expect(findSummary({ added: 0, updated: 0, unchanged: 4 })).toBe('Your wallet already has everything in your calendar');
    expect(findSummary({ added: 0, updated: 0, unchanged: 0 })).toBe('No travel bookings found in your calendar yet');
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/utils/calendarBookings.test.ts`
Expected: FAIL ("Configuration error" / cannot find module).

- [ ] **Step 3: Implement**

```ts
// utils/calendarBookings.ts
/**
 * Find my bookings (spec docs/superpowers/specs/2026-12-11-getting-bookings-in-design.md): which calendar events are
 * travel, and exactly what of them leaves the phone. Gmail ("Events from Gmail") and Apple Mail already add flights,
 * trains, stays and reservations to the calendar. Supernova's own subscribed calendar is never read back. Pure.
 */
export interface CalEvent { id: string; calendarId: string; title: string; startDate: string; endDate: string; allDay: boolean; location?: string | null; notes?: string | null; lastModifiedDate?: string | null }
export interface CalCalendar { id: string; title: string; source?: { name?: string } | null }
export interface SentEvent { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null; notes: string | null }

export const MAX_EVENTS = 60;
const YEAR_MS = 366 * 86_400_000;
const OURS = /supernovatravel|supernova-a2125/i;
const TITLE = /\b(flight|flug|vol|vuelo|train|zug|rail|bus|ferry|stay|hotel|check[- ]?in|reservation|booking|ride|car rental|rental car|airbnb|cruise)\b|→|->/i;
const FLIGHT_NO = /\b[A-Z]{2}\s?\d{2,4}\b/;
const PLACE = /\b(airport|aeropuerto|aéroport|flughafen|terminal|station|bahnhof|hauptbahnhof|gare|stazione|estación|hbf)\b|\([A-Z]{3}\)/i;

export function isOurCalendar(c: CalCalendar): boolean {
  return /^supernova\b/i.test(c.title.trim()) || OURS.test(c.source?.name ?? '');
}

export function looksLikeTravel(e: CalEvent): boolean {
  return TITLE.test(e.title) || FLIGHT_NO.test(e.title) || PLACE.test(e.location ?? '');
}

export const sentKey = (e: CalEvent) => `${e.id}|${e.lastModifiedDate ?? e.startDate}`;

export function pickTravelEvents(events: CalEvent[], calendars: CalCalendar[], nowMs: number, alreadySent: Set<string>): { send: SentEvent[]; keys: string[]; travelCount: number } {
  const ours = new Set(calendars.filter(isOurCalendar).map((c) => c.id));
  const travel = events.filter((e) => {
    if (ours.has(e.calendarId)) return false;
    if (OURS.test(e.title) || OURS.test(e.notes ?? '') || OURS.test(e.location ?? '')) return false;
    const start = Date.parse(e.startDate); const end = Date.parse(e.endDate);
    if (!Number.isFinite(start) || (Number.isFinite(end) ? end : start) < nowMs || start > nowMs + YEAR_MS) return false;
    return looksLikeTravel(e);
  }).sort((a, b) => Date.parse(a.startDate) - Date.parse(b.startDate));
  const fresh = travel.filter((e) => !alreadySent.has(sentKey(e))).slice(0, MAX_EVENTS);
  return {
    travelCount: travel.length,
    keys: fresh.map(sentKey),
    send: fresh.map((e) => ({
      id: e.id, title: e.title.slice(0, 300), start: e.startDate, end: e.endDate, allDay: !!e.allDay,
      location: e.location ? e.location.slice(0, 300) : null, notes: e.notes ? e.notes.slice(0, 2000) : null,
    })),
  };
}

export function findSummary(r: { added: number; updated: number; unchanged: number }): string {
  const had = r.updated + r.unchanged;
  if (r.added === 0) return had ? 'Your wallet already has everything in your calendar' : 'No travel bookings found in your calendar yet';
  const added = `Added ${r.added} booking${r.added === 1 ? '' : 's'}`;
  return had ? `${added} · ${had} ${had === 1 ? 'was' : 'were'} already in your wallet` : added;
}
```

- [ ] **Step 4: Run tests, commit**

Run: `npx jest __tests__/utils/calendarBookings.test.ts`
Expected: PASS.

```bash
git add utils/calendarBookings.ts __tests__/utils/calendarBookings.test.ts
git commit -m "feat(find-bookings): pick the travel events from the calendar — never Supernova's own, only upcoming, only new"
```

---

### Task 2: Server: calendar source in Smart import (pure)

**Files:**
- Modify: `functions/src/bookingMerge.ts` (`planImport` takes a `source`; calendar creates are never marked cancelled)
- Modify: `functions/src/emailImport.ts` (`bookingsFromParse` takes an optional `maxBookings`)
- Modify: `functions/src/aiConsent.ts` (`AI_CONSENT_VERSION` 5, purpose `calendar` min 5)
- Create: `functions/src/calendarImport.ts` (pure: request validation, prompt text, daily quota)
- Test: `__tests__/functions/calendarImport.test.ts`

**Interfaces:**
- Consumes: `planImport`, `mergeWrite` (Smart import); `bookingsFromParse`, `buildExtractionPrompt`.
- Produces:
  - `planImport(docs, wallet, o: { sentAtMs; nowMs; source?: Source })` (default `'email'`)
  - `bookingsFromParse(parsed, ctx, maxBookings = MAX_BOOKINGS_PER_EMAIL)`
  - `export const CALENDAR_DAILY_RUNS = 3`
  - `export const MAX_CALENDAR_BOOKINGS = 30`
  - `export function validCalendarRequest(data: unknown): { runId: string; events: { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null; notes: string | null }[] } | null`
  - `export function calendarPrompt(base: string): string`
  - `export function calendarEventsText(events: { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null; notes: string | null }[]): string`
  - `export function calendarQuota(doc: { count?: number } | undefined): { ok: boolean; next: number }`
  - `export const dayKey = (ms: number) => string`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/functions/calendarImport.test.ts
import { validCalendarRequest, calendarQuota, calendarEventsText, calendarPrompt, CALENDAR_DAILY_RUNS, MAX_CALENDAR_BOOKINGS } from '../../functions/src/calendarImport';
import { planImport, type Saved } from '../../functions/src/bookingMerge';
import { bookingsFromParse } from '../../functions/src/emailImport';
import { AI_CONSENT_MIN, AI_CONSENT_VERSION } from '../../functions/src/aiConsent';

const event = (over: Record<string, unknown> = {}) => ({ id: 'e1', title: 'Train to Vienna', start: '2027-02-22T09:00:00.000Z', end: '2027-02-22T11:00:00.000Z', allDay: false, location: null, notes: null, ...over });

describe('validCalendarRequest', () => {
  it('accepts a run id and up to 60 events with the whitelisted fields only', () => {
    const r = validCalendarRequest({ runId: 'r123456789', events: [event({ extra: 'dropped' })] });
    expect(r!.events[0]).toEqual(event());
  });
  it('refuses junk, empty and oversized requests', () => {
    expect(validCalendarRequest(null)).toBeNull();
    expect(validCalendarRequest({ runId: 'r1', events: [] })).toBeNull();
    expect(validCalendarRequest({ runId: 'r123456789', events: Array.from({ length: 61 }, () => event()) })).toBeNull();
    expect(validCalendarRequest({ runId: 'r123456789', events: [{ id: 'x' }] })).toBeNull();
  });
});

describe('calendarQuota', () => {
  it('three runs a day', () => {
    expect(calendarQuota(undefined)).toEqual({ ok: true, next: 1 });
    expect(calendarQuota({ count: CALENDAR_DAILY_RUNS - 1 })).toEqual({ ok: true, next: CALENDAR_DAILY_RUNS });
    expect(calendarQuota({ count: CALENDAR_DAILY_RUNS }).ok).toBe(false);
  });
});

describe('prompt', () => {
  it('lists the events and asks for bookings only', () => {
    expect(calendarEventsText([event()])).toContain('Train to Vienna');
    const p = calendarPrompt('BASE');
    expect(p).toContain('BASE');
    expect(p).toContain('calendar events');
    expect(p).toContain(String(MAX_CALENDAR_BOOKINGS));
  });
});

describe('calendar import only fills (trust rule 6)', () => {
  it('a calendar booking never changes or cancels a saved one', () => {
    const wallet: Saved[] = [{ id: 'r1', collection: 'reservations', data: { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2027-02-22', confirmationCode: 'RJ8821', departureLocalTime: '09:19' } }];
    const plan = planImport([{ collection: 'reservations', data: { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2027-02-22', confirmationCode: 'RJ8821', departureLocalTime: '10:00', seat: '4B' }, emailKind: 'cancellation' }], wallet, { sentAtMs: 2, nowMs: 3, source: 'calendar' });
    expect(plan.updates[0].result.changed).toEqual([]);
    expect(plan.updates[0].result.cancelled).toBe(false);
    expect(plan.updates[0].result.filled.map((f) => f.field)).toEqual(['seat']);
  });
  it('a new calendar booking is never saved as cancelled', () => {
    const plan = planImport([{ collection: 'reservations', data: { type: 'hotel', title: 'Sacher', checkIn: '2027-02-22' }, emailKind: 'cancellation' }], [], { sentAtMs: 2, nowMs: 3, source: 'calendar' });
    expect(plan.creates[0].data.cancelledByImport).toBeUndefined();
  });
});

describe('maxBookings', () => {
  it('the calendar keeps up to 30 bookings from one answer (email stays at 6)', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ kind: 'reservation', reservationType: 'restaurant', fields: { title: `R${i}`, confirmationCode: `C${i}xx` } }));
    const ctx = { uid: 'u', emailImportId: 'cal_1', nowIso: 'x' };
    expect(bookingsFromParse({ bookings: many }, ctx)).toHaveLength(6);
    expect(bookingsFromParse({ bookings: many }, ctx, MAX_CALENDAR_BOOKINGS)).toHaveLength(12);
  });
});

describe('consent', () => {
  it('calendar needs version 5; older features keep their minimums', () => {
    expect(AI_CONSENT_VERSION).toBe(5);
    expect(AI_CONSENT_MIN.calendar).toBe(5);
    expect(AI_CONSENT_MIN.trip).toBe(1);
    expect(AI_CONSENT_MIN.screenshots).toBe(4);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/functions/calendarImport.test.ts`
Expected: FAIL (cannot find module `calendarImport`).

- [ ] **Step 3: Implement**

In `functions/src/bookingMerge.ts`, `planImport`:
- change the options type to `o: { sentAtMs: number; nowMs: number; source?: Source }`;
- pass `source: o.source ?? 'email'` to `mergeWrite`;
- change the cancellation spread to `...(d.emailKind === 'cancellation' && (o.source ?? 'email') === 'email' ? { cancelledByImport: { sentAtMs: o.sentAtMs } } : {})`.

In `functions/src/emailImport.ts`:
- change the signature to `export function bookingsFromParse(parsed: unknown, ctx: { uid: string; emailImportId: string; nowIso: string }, maxBookings = MAX_BOOKINGS_PER_EMAIL): WalletDoc[]`;
- change `if (out.length >= MAX_BOOKINGS_PER_EMAIL) break;` to `if (out.length >= maxBookings) break;`.

In `functions/src/aiConsent.ts`:
- `AI_CONSENT_VERSION = 5`;
- `AiPurpose` gains `'calendar'`;
- `AI_CONSENT_MIN` gains `calendar: 5`;
- add a line to the file's version history comment if it has one: `5 (2026-12-14): Find my bookings sends upcoming travel events from the phone's calendar.`

```ts
// functions/src/calendarImport.ts
/**
 * Find my bookings — the server's pure rules (spec 2026-12-11 "Find my bookings"): what a request may hold, the prompt
 * that turns calendar events into bookings (the email importer's booking shape), and the daily run limit.
 */
export const CALENDAR_DAILY_RUNS = 3;
export const MAX_CALENDAR_BOOKINGS = 30;
const MAX_EVENTS = 60;

type Ev = { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null; notes: string | null };
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export function validCalendarRequest(data: unknown): { runId: string; events: Ev[] } | null {
  const d = data as { runId?: unknown; events?: unknown } | null;
  if (!d || typeof d.runId !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(d.runId)) return null;
  if (!Array.isArray(d.events) || d.events.length === 0 || d.events.length > MAX_EVENTS) return null;
  const events: Ev[] = [];
  for (const raw of d.events as Record<string, unknown>[]) {
    const id = str(raw?.id, 200); const title = str(raw?.title, 300); const start = str(raw?.start, 40); const end = str(raw?.end, 40);
    if (!id || !title || !start || !end) return null;
    events.push({ id, title, start, end, allDay: raw.allDay === true, location: str(raw.location, 300), notes: str(raw.notes, 2000) });
  }
  return { runId: d.runId, events };
}

export function calendarEventsText(events: Ev[]): string {
  return events.map((e, i) => [
    `EVENT ${i + 1} (eventId ${e.id})`, `Title: ${e.title}`, `Starts: ${e.start}${e.allDay ? ' (all day)' : ''}`, `Ends: ${e.end}`,
    e.location ? `Location: ${e.location}` : null, e.notes ? `Notes: ${e.notes}` : null,
  ].filter(Boolean).join('\n')).join('\n\n');
}

export function calendarPrompt(base: string): string {
  return `${base}

These are calendar events from the traveler's phone (Gmail and Apple Mail add bookings to the calendar). Each event that is
a real travel booking — a flight, train, bus, ferry, hotel or rental stay, car rental, restaurant or activity reservation —
becomes one entry in the formats above. Return {"bookings": [ ... ]}, at most ${MAX_CALENDAR_BOOKINGS}. Skip anything that isn't
a booking (birthdays, meetings, holidays, reminders). Never invent a confirmation code, seat or time the event doesn't show.
Every entry is "emailKind": "confirmation".`;
}

export function calendarQuota(doc: { count?: number } | undefined): { ok: boolean; next: number } {
  const count = typeof doc?.count === 'number' ? doc.count : 0;
  return count >= CALENDAR_DAILY_RUNS ? { ok: false, next: count } : { ok: true, next: count + 1 };
}

export const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
```

In `utils/aiConsent.ts` (the app mirror):
- `AI_CONSENT_VERSION = 5`;
- `AiPurpose` gains `'calendar'`;
- `AI_CONSENT_MIN` gains `calendar: 5`.

In `components/ai/AiConsentSheet.tsx`, add to `LEAD`:

```ts
  calendar: {
    title: 'Find bookings with AI',
    sends: 'The upcoming travel events in your calendar — titles, times, places and notes — to turn them into wallet bookings. Nothing else in your calendar.',
  },
```

- [ ] **Step 4: Run tests, build, commit**

Run: `npx jest __tests__/functions/calendarImport.test.ts __tests__/functions/bookingMerge.test.ts __tests__/functions/emailImport.test.ts && (cd functions && npm run build 2>&1 | tail -2) && npx tsc --noEmit -p . 2>&1 | grep -E "aiConsent|AiConsentSheet" | head`
Expected: PASS; build OK; no type errors. If a consent test elsewhere pins `AI_CONSENT_VERSION` = 4 (`grep -rn "AI_CONSENT_VERSION).toBe" __tests__`), update it to 5 and ledger a Ruling.

```bash
git add functions/src/bookingMerge.ts functions/src/emailImport.ts functions/src/aiConsent.ts functions/src/calendarImport.ts utils/aiConsent.ts components/ai/AiConsentSheet.tsx __tests__
git commit -m "feat(find-bookings): calendar source fills only; consent v5 'calendar'; request, prompt and daily limit (pure)"
```

---

### Task 3: Server: the `importCalendarBookings` callable

**Files:**
- Create: `functions/src/calendarImportFunctions.ts`
- Modify: `functions/src/index.ts` (export)

**Interfaces:**
- Consumes: Task 2 (`validCalendarRequest`, `calendarPrompt`, `calendarEventsText`, `calendarQuota`, `dayKey`, `MAX_CALENDAR_BOOKINGS`, `planImport` with `source`); `bookingsFromParse`; `buildExtractionPrompt`; `hasAiConsent`; `isPaidTier`; `matchOne`; `GEMINI_MODEL`, `thinkingFor`.
- Produces:
  - callable `importCalendarBookings({ runId, events }) → { added: number; updated: number; unchanged: number }`
  - Errors: `failed-precondition` (consent); `permission-denied` (not Pro); `resource-exhausted` (3 runs today); `unavailable` (AI).

- [ ] **Step 1: Implement**

```ts
// functions/src/calendarImportFunctions.ts
/**
 * `importCalendarBookings` — Find my bookings (spec 2026-12-11). Order: the request, AI consent (calendar), Pro, the
 * daily limit (claimed before any cost, given back on an AI failure), one Gemini call turning the events into bookings,
 * then Smart import's planImport with source 'calendar' (fills blanks only) in the same per-person transaction as email,
 * then trip matching for new bookings. Events are never stored or logged — only counts.
 */
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { GoogleGenerativeAI, type GenerationConfig } from '@google/generative-ai';
import { GEMINI_MODEL, thinkingFor } from './agentModel';
import { AI_CONSENT_REQUIRED_MESSAGE, hasAiConsent } from './aiConsent';
import { isPaidTier } from './flightPolling';
import { buildExtractionPrompt } from './parseTravelConfirmation';
import { bookingsFromParse } from './emailImport';
import { planImport, type Saved } from './bookingMerge';
import { calendarEventsText, calendarPrompt, calendarQuota, dayKey, MAX_CALENDAR_BOOKINGS, validCalendarRequest } from './calendarImport';
import { matchOne } from './bookingMatchFunctions';

const db = () => admin.firestore();

export const importCalendarBookings = onCall({ region: 'us-central1', timeoutSeconds: 120, memory: '512MiB' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in');
  const uid = req.auth.uid;
  const ask = validCalendarRequest(req.data);
  if (!ask) throw new HttpsError('invalid-argument', "Couldn't read your calendar. Try again");

  const user = (await db().doc(`users/${uid}`).get()).data();
  if (!hasAiConsent(user, 'calendar')) throw new HttpsError('failed-precondition', AI_CONSENT_REQUIRED_MESSAGE);
  if (!isPaidTier(String(user?.tier ?? 'free'))) throw new HttpsError('permission-denied', 'Find my bookings is a Pro feature.');

  const now = Date.now();
  const quotaRef = db().doc(`usage_quotas/${uid}/calendarImports/${dayKey(now)}`);
  await db().runTransaction(async (tx) => {
    const q = calendarQuota((await tx.get(quotaRef)).data() as { count?: number } | undefined);
    if (!q.ok) throw new HttpsError('resource-exhausted', "You've checked your calendar a few times today. Try again tomorrow.");
    tx.set(quotaRef, { count: q.next }, { merge: true });
  });
  const giveBack = () => db().runTransaction(async (tx) => {
    const c = ((await tx.get(quotaRef)).data()?.count ?? 1) as number;
    tx.set(quotaRef, { count: Math.max(0, c - 1) }, { merge: true });
  }).catch(() => {});

  let parsed: unknown = null;
  try {
    const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY ?? '').getGenerativeModel({
      model: GEMINI_MODEL,
      generationConfig: { responseMimeType: 'application/json', thinkingConfig: thinkingFor(GEMINI_MODEL) } as GenerationConfig,
    });
    const out = (await model.generateContent([{ text: calendarPrompt(buildExtractionPrompt()) }, { text: calendarEventsText(ask.events) }], { timeout: 90_000 })).response.text();
    parsed = JSON.parse(out.replace(/^```json\s*/m, '').replace(/\s*```$/m, '').trim());
  } catch (err) {
    console.warn('importCalendarBookings: AI failed', { uid, err: String(err).slice(0, 160) });
    await giveBack();
    throw new HttpsError('unavailable', "Couldn't read your calendar right now. Try again");
  }

  const docs = bookingsFromParse(parsed, { uid, emailImportId: `cal_${ask.runId}`, nowIso: new Date(now).toISOString() }, MAX_CALENDAR_BOOKINGS)
    .map((d) => ({ ...d, emailKind: 'confirmation' as const, data: { ...d.data, source: 'calendar' } }));
  if (docs.length === 0) return { added: 0, updated: 0, unchanged: 0 };

  const lockRef = db().doc(`users/${uid}/private/importLock`);
  let created: { ref: FirebaseFirestore.DocumentReference; kind: 'boarding_pass' | 'reservation' }[] = [];
  let updated = 0; let unchanged = 0;
  await db().runTransaction(async (tx) => {
    created = []; updated = 0; unchanged = 0;
    await tx.get(lockRef);
    const wallet: Saved[] = [];
    for (const col of ['boarding_passes', 'reservations'] as const) {
      if (!docs.some((d) => d.collection === col)) continue;
      (await tx.get(db().collection(col).where('ownerUid', '==', uid))).docs.forEach((s) => wallet.push({ id: s.id, collection: col, data: s.data() }));
    }
    const plan = planImport(docs, wallet, { sentAtMs: now, nowMs: now, source: 'calendar' });
    for (const u of plan.updates) {
      // Calendar matches only fill blanks; the stamp is left alone so a later email still counts as newer.
      const { lastImportSentAtMs: _stamp, ...fill } = u.result.update;
      if (u.result.filled.length) { tx.update(db().doc(`${u.collection}/${u.id}`), fill); updated++; } else unchanged++;
    }
    for (const c of plan.creates) {
      const { lastImportSentAtMs: _stamp, ...data } = c.data;
      const ref = db().collection(c.collection).doc();
      tx.set(ref, data);
      created.push({ ref, kind: c.collection === 'boarding_passes' ? 'boarding_pass' : 'reservation' });
    }
    if (created.length || updated) tx.set(lockRef, { atMs: now }, { merge: true });
  });
  for (const c of created) await matchOne(uid, c.kind, c.ref.id).catch(() => undefined);
  console.log('importCalendarBookings', { uid, events: ask.events.length, added: created.length, updated, unchanged });
  return { added: created.length, updated, unchanged };
});
```

In `functions/src/index.ts`, beside `mergeBookings`: `export { importCalendarBookings } from './calendarImportFunctions';`

**Note on the stamp:** a calendar import must not stamp `lastImportSentAtMs`. The calendar has no email time, and stamping "now" would make a real email sent earlier look "older" and be ignored.

- [ ] **Step 2: Build and run the related tests**

Run: `(cd functions && npm run build 2>&1 | tail -2) && npx jest __tests__/functions/calendarImport.test.ts __tests__/functions/bookingMerge.test.ts`
Expected: build OK; PASS.

- [ ] **Step 3: Commit**

```bash
git add functions/src/calendarImportFunctions.ts functions/src/index.ts
git commit -m "feat(find-bookings): importCalendarBookings — consent, Pro, 3 a day, one AI read, smart import (fill only), trip matching"
```

---

### Task 4: App: reading the calendar and running Find my bookings

**Files:**
- Modify: `package.json` / `package-lock.json` (`npx expo install expo-calendar`)
- Modify: `app.json` (plugin config + Android permissions)
- Create: `services/calendarBookings.ts`
- Create: `hooks/useFindBookings.ts`

**Interfaces:**
- Consumes: Task 1 (`pickTravelEvents`, `findSummary`, `CalEvent`, `CalCalendar`); callable `importCalendarBookings`; `useAiConsentGate` (`requireConsent(purpose, action)` + `consentSheet`); `useProGate`.
- Produces:
  - `export async function calendarPermission(): Promise<'granted' | 'denied' | 'undetermined'>`
  - `export async function askCalendarPermission(): Promise<boolean>`
  - `export async function scanCalendar(uid: string): Promise<{ send: SentEvent[]; keys: string[]; travelCount: number }>`
  - `export async function rememberSent(uid: string, keys: string[]): Promise<void>`
  - `export async function runFind(uid: string): Promise<{ added: number; updated: number; unchanged: number; travelCount: number }>`
  - `export const AUTO_KEY = (uid: string) => string`
  - `export function useFindBookings(): { state: 'idle' | 'asking' | 'running' | 'done' | 'error'; summary: string | null; error: string | null; freeCount: number | null; start: () => void; consentSheet: JSX.Element | null; auto: boolean; setAuto: (on: boolean) => void }`

- [ ] **Step 1: Install and configure**

Run: `npx expo install expo-calendar`
Expected: an SDK 54-compatible version is added to `package.json`.

In `app.json` `expo.plugins`, add:

```json
["expo-calendar", { "calendarPermission": "Supernova reads upcoming travel in your calendar — flights, trains and hotels — to fill your wallet.", "remindersPermission": false }]
```

Check the plugin's accepted options with `cat node_modules/expo-calendar/plugin/build/withCalendar.js | head -40`. If `remindersPermission: false` isn't supported, omit it, and ledger that iOS will carry an unused reminders string.

In `expo.android.blockedPermissions` (create the array if missing), add `"android.permission.WRITE_CALENDAR"`.

- [ ] **Step 2: `services/calendarBookings.ts`**

```ts
import * as Calendar from 'expo-calendar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase';
import { pickTravelEvents, type CalCalendar, type CalEvent, type SentEvent } from '@/utils/calendarBookings';

/**
 * Find my bookings on the phone (spec 2026-12-11): read upcoming events (read only), keep the travel ones
 * (utils/calendarBookings), send only those to importCalendarBookings, and remember what was sent.
 */
const SENT_KEY = (uid: string) => `calendarSent:${uid}`;
export const AUTO_KEY = (uid: string) => `calendarAuto:${uid}`;
const LAST_AUTO_KEY = (uid: string) => `calendarAutoLast:${uid}`;
const YEAR_MS = 366 * 86_400_000;

export async function calendarPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  const p = await Calendar.getCalendarPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

export async function askCalendarPermission(): Promise<boolean> {
  return (await Calendar.requestCalendarPermissionsAsync()).granted;
}

async function sentSet(uid: string): Promise<Set<string>> {
  try { return new Set(JSON.parse((await AsyncStorage.getItem(SENT_KEY(uid))) ?? '[]')); } catch { return new Set(); }
}

export async function rememberSent(uid: string, keys: string[]): Promise<void> {
  const s = await sentSet(uid);
  keys.forEach((k) => s.add(k));
  // Bounded: the newest 2000 keys are plenty for a year of travel.
  await AsyncStorage.setItem(SENT_KEY(uid), JSON.stringify([...s].slice(-2000))).catch(() => {});
}

export async function scanCalendar(uid: string): Promise<{ send: SentEvent[]; keys: string[]; travelCount: number }> {
  const calendars = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)) as unknown as CalCalendar[];
  const now = Date.now();
  const raw = await Calendar.getEventsAsync(calendars.map((c) => c.id), new Date(now - 86_400_000), new Date(now + YEAR_MS));
  const events: CalEvent[] = raw.map((e) => ({
    id: e.id, calendarId: e.calendarId, title: e.title ?? '', startDate: String(e.startDate), endDate: String(e.endDate),
    allDay: !!e.allDay, location: e.location ?? null, notes: e.notes ?? null, lastModifiedDate: e.lastModifiedDate ? String(e.lastModifiedDate) : null,
  }));
  return pickTravelEvents(events, calendars, now, await sentSet(uid));
}

export async function runFind(uid: string): Promise<{ added: number; updated: number; unchanged: number; travelCount: number }> {
  const { send, keys, travelCount } = await scanCalendar(uid);
  if (send.length === 0) return { added: 0, updated: 0, unchanged: 0, travelCount };
  const runId = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const res = await httpsCallable<unknown, { added: number; updated: number; unchanged: number }>(functions, 'importCalendarBookings', { timeout: 120_000 })({ runId, events: send });
  await rememberSent(uid, keys);
  return { ...res.data, travelCount };
}

/** The daily re-check on app open: on, permitted, and not run in the last 20 hours. */
export async function autoCheckDue(uid: string): Promise<boolean> {
  const on = (await AsyncStorage.getItem(AUTO_KEY(uid)).catch(() => null)) === '1';
  if (!on || (await calendarPermission()) !== 'granted') return false;
  const last = Number((await AsyncStorage.getItem(LAST_AUTO_KEY(uid)).catch(() => null)) ?? 0);
  return Date.now() - last > 20 * 3_600_000;
}

export async function markAutoRan(uid: string): Promise<void> {
  await AsyncStorage.setItem(LAST_AUTO_KEY(uid), String(Date.now())).catch(() => {});
}
```

(In the Produces list above, `autoCheckDue` and `markAutoRan` belong with `runFind`; Task 5 consumes them.)

- [ ] **Step 3: `hooks/useFindBookings.ts`**

Read `components/ai/useAiConsentGate.tsx` first (`sed -n 1,60p components/ai/useAiConsentGate.tsx`) for the exact `requireConsent` signature and how `consentSheet` is returned. Then:

```ts
import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { Linking } from 'react-native';
import { useAuthStore } from '@/stores/useAuthStore';
import { useProGate } from '@/hooks/useProGate';
import { useAiConsentGate } from '@/components/ai/useAiConsentGate';
import { askCalendarPermission, calendarPermission, runFind, scanCalendar, AUTO_KEY } from '@/services/calendarBookings';
import { findSummary } from '@/utils/calendarBookings';

/** Find my bookings: permission → (free: count + paywall) → AI consent → run → summary. One flow for every entry point. */
export function useFindBookings() {
  const uid = useAuthStore((s) => s.user?.uid ?? '');
  const { isPro, openPaywall } = useProGate();
  const { requireConsent, consentSheet } = useAiConsentGate();
  const queryClient = useQueryClient();
  const [state, setState] = useState<'idle' | 'asking' | 'running' | 'done' | 'error'>('idle');
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [freeCount, setFreeCount] = useState<number | null>(null);
  const [auto, setAutoState] = useState(false);

  useEffect(() => {
    if (!uid) return;
    AsyncStorage.getItem(AUTO_KEY(uid)).then((v) => setAutoState(v === '1')).catch(() => {});
  }, [uid]);

  const setAuto = useCallback((on: boolean) => {
    setAutoState(on);
    AsyncStorage.setItem(AUTO_KEY(uid), on ? '1' : '0').catch(() => {});
  }, [uid]);

  const start = useCallback(async () => {
    if (!uid) return;
    setError(null);
    setState('asking');
    const perm = await calendarPermission().catch(() => 'denied' as const);
    if (perm === 'denied') { setState('error'); setError('Calendar access is off. Turn it on in Settings to find your bookings.'); Linking.openSettings().catch(() => {}); return; }
    if (perm === 'undetermined' && !(await askCalendarPermission().catch(() => false))) { setState('idle'); return; }
    if (!isPro) {
      // Free: the phone's own count, no AI call (spec), then the paywall.
      const { travelCount } = await scanCalendar(uid).catch(() => ({ travelCount: 0 }));
      setFreeCount(travelCount);
      setState('idle');
      openPaywall();
      return;
    }
    requireConsent('calendar', async () => {
      setState('running');
      try {
        const r = await runFind(uid);
        setSummary(findSummary(r));
        setState('done');
        setAuto(true);
        queryClient.invalidateQueries({ queryKey: ['reservations'] });
        queryClient.invalidateQueries({ queryKey: ['boardingPasses'] });
        queryClient.invalidateQueries({ queryKey: ['tripBookings'] });
      } catch (e) {
        setState('error');
        setError(String((e as { message?: string })?.message ?? '').includes('few times today')
          ? "You've checked your calendar a few times today. Try again tomorrow."
          : "Couldn't read your calendar right now. Try again in a moment.");
      }
    });
  }, [uid, isPro, openPaywall, requireConsent, queryClient, setAuto]);

  return { state, summary, error, freeCount, start, consentSheet, auto, setAuto };
}
```

If `requireConsent`'s action type isn't async-friendly, wrap the async body in `() => { void (async () => { … })(); }` and ledger it.

- [ ] **Step 4: Type-check, commit**

Run: `npx tsc --noEmit -p . 2>&1 | grep -E "calendarBookings|useFindBookings|app.json" | head`
Expected: no errors.

```bash
git add package.json package-lock.json app.json services/calendarBookings.ts hooks/useFindBookings.ts
git commit -m "feat(find-bookings): read the calendar (read only), send travel events, remember what was sent; one hook for the flow"
```

---

### Task 5: App: the Find my bookings screen and its ways in

**Files:**
- Create: `app/(wallet)/find-bookings.tsx` (explainer, button, result, auto-check switch)
- Create: `components/wallet/FindBookingsRow.tsx` (slim wallet row like `EmailImportRow`)
- Create: `hooks/useCalendarAutoCheck.ts` (daily re-check on app open)
- Modify: `app/(wallet)/index.tsx` (row under `EmailImportRow`; empty-state action)
- Modify: `app/(tabs)/_layout.tsx` (mount `useCalendarAutoCheck`)

**Interfaces:**
- Consumes: Task 4 (`useFindBookings`, `autoCheckDue`, `markAutoRan`, `runFind`).

- [ ] **Step 1: `components/wallet/FindBookingsRow.tsx`**

```tsx
import React, { useCallback } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CalendarCheck, CaretRight } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';

/** The wallet's way into Find my bookings: one slim line, like Email import's. */
export function FindBookingsRow() {
  const { colors } = useTheme();
  const open = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/(wallet)/find-bookings');
  }, []);
  return (
    <TouchableOpacity onPress={open} style={[styles.row, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }]} accessibilityRole="button" accessibilityLabel="Find my bookings in your calendar">
      <CalendarCheck size={18} color={colors.text.secondary} weight="duotone" />
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text.primary }]}>Find my bookings</Text>
        <Text style={[styles.sub, { color: colors.text.tertiary }]}>From flights, trains and hotels already in your calendar</Text>
      </View>
      <CaretRight size={14} color={colors.text.tertiary} weight="bold" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], minHeight: 56, paddingHorizontal: Spacing['4'], borderRadius: BorderRadius.xl, borderWidth: StyleSheet.hairlineWidth, marginHorizontal: 20, marginBottom: Spacing['3'] },
  text: { flex: 1 },
  title: { fontSize: FontSize.base, fontWeight: FontWeight.medium },
  sub: { fontSize: FontSize.xs },
});
```

Before finalising, match `EmailImportRow`'s outer margins (`sed -n 25,80p components/wallet/EmailImportRow.tsx`), so the two rows line up.

- [ ] **Step 2: `app/(wallet)/find-bookings.tsx`**

```tsx
import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { CalendarCheck, ShieldCheck } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { WalletHeader } from '@/components/wallet/WalletHeader';
import { Button } from '@/components/ui/Button';
import { useFindBookings } from '@/hooks/useFindBookings';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';

/**
 * Find my bookings (spec 2026-12-11): Gmail and Apple Mail already put flights, trains and hotels in your calendar —
 * one tap turns them into wallet bookings, through smart import (no duplicates; the calendar only fills blanks).
 */
export default function FindBookingsScreen() {
  const { colors } = useTheme();
  const { state, summary, error, freeCount, start, consentSheet, auto, setAuto } = useFindBookings();
  const busy = state === 'asking' || state === 'running';
  return (
    <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
      <WalletHeader title="Find my bookings" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.icon, { backgroundColor: colors.background.card }]}>
          <CalendarCheck size={30} color={colors.brand.purple} weight="duotone" />
        </View>
        <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">Your bookings are probably already in your calendar</Text>
        <Text style={[styles.body, { color: colors.text.secondary }]}>
          Gmail and Apple Mail add flights, trains, hotels and reservations to your calendar. Supernova reads just those — upcoming travel, nothing else — and adds them to your wallet.
        </Text>
        <View style={[styles.note, { backgroundColor: colors.background.card }]}>
          <ShieldCheck size={18} color={colors.text.secondary} weight="duotone" />
          <Text style={[styles.noteText, { color: colors.text.secondary }]}>Nothing is ever added twice, and your calendar is never changed.</Text>
        </View>
        <Button label={state === 'running' ? 'Reading your calendar…' : 'Find my bookings'} onPress={start} loading={busy} disabled={busy} size="lg" />
        {freeCount != null ? (
          <Text style={[styles.result, { color: colors.text.primary }]}>
            {freeCount ? `Found ${freeCount} travel booking${freeCount === 1 ? '' : 's'} in your calendar · Unlock with Pro` : 'No travel bookings in your calendar yet'}
          </Text>
        ) : null}
        {summary ? <Text style={[styles.result, { color: colors.text.primary }]} accessibilityLiveRegion="polite">{summary}</Text> : null}
        {error ? <Text style={[styles.error, { color: colors.text.secondary }]}>{error}</Text> : null}
        {state === 'done' || auto ? (
          <View style={[styles.switchRow, { borderColor: colors.background.cardBorder }]}>
            <View style={styles.switchText}>
              <Text style={[styles.switchTitle, { color: colors.text.primary }]}>Check my calendar for new bookings</Text>
              <Text style={[styles.switchSub, { color: colors.text.tertiary }]}>Once a day when you open Supernova</Text>
            </View>
            <Switch value={auto} onValueChange={setAuto} accessibilityLabel="Check my calendar for new bookings" />
          </View>
        ) : null}
      </ScrollView>
      {consentSheet}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20, gap: Spacing['4'] },
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 24, fontWeight: FontWeight.semiBold, letterSpacing: -0.4 },
  body: { fontSize: FontSize.base, lineHeight: 22 },
  note: { flexDirection: 'row', gap: Spacing['3'], alignItems: 'center', padding: Spacing['4'], borderRadius: BorderRadius.xl },
  noteText: { flex: 1, fontSize: FontSize.sm },
  result: { fontSize: FontSize.base, fontWeight: FontWeight.medium, textAlign: 'center' },
  error: { fontSize: FontSize.sm, textAlign: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing['4'], minHeight: 56 },
  switchText: { flex: 1 },
  switchTitle: { fontSize: FontSize.base },
  switchSub: { fontSize: FontSize.xs },
});
```

If `Button` doesn't accept `size`/`loading`/`disabled` (`grep -n "interface ButtonProps" -A12 components/ui/Button.tsx`), drop the unsupported props and ledger it. The route needs no registration if `app/(wallet)/_layout.tsx` is a plain Stack (`sed -n 1,40p "app/(wallet)/_layout.tsx"`); add a `<Stack.Screen name="find-bookings" />` if it lists screens explicitly.

- [ ] **Step 3: Wallet row and empty state**

In `app/(wallet)/index.tsx`:
- Import `FindBookingsRow` and render `<FindBookingsRow />` directly below `<EmailImportRow />`.
- Find the wallet's empty-state `EmptyState` (`grep -n "walletIsEmpty" -A12 "app/(wallet)/index.tsx"`). If it has one action, add a secondary one with `secondaryLabel="Find my bookings"` and `onSecondary={() => router.push('/(wallet)/find-bookings')}`. If it already has a secondary, leave it, since the row sits right above.

- [ ] **Step 4: Daily re-check on app open: `hooks/useCalendarAutoCheck.ts`**

```ts
import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/useAuthStore';
import { isPaidTier } from '@/utils/proFeatures';
import { autoCheckDue, markAutoRan, runFind } from '@/services/calendarBookings';

/** Find my bookings' daily re-check (spec): Pro, switched on, permitted, at most once a day, only new events. Silent. */
export function useCalendarAutoCheck() {
  const uid = useAuthStore((s) => s.user?.uid ?? '');
  const tier = useAuthStore((s) => s.tier);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!uid || !isPaidTier(tier)) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        if (!(await autoCheckDue(uid))) return;
        await markAutoRan(uid);
        const r = await runFind(uid);
        if (r.added || r.updated) {
          queryClient.invalidateQueries({ queryKey: ['reservations'] });
          queryClient.invalidateQueries({ queryKey: ['boardingPasses'] });
        }
      } catch {
        // Quiet: the next open tries again tomorrow.
      } finally {
        busy = false;
      }
    };
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, [uid, tier, queryClient]);
}
```

Mount it in `app/(tabs)/_layout.tsx` beside the other app-wide hooks (`grep -n "useWidgetSync\|useOfflinePrefetch" "app/(tabs)/_layout.tsx"`): `useCalendarAutoCheck();`.

**Consent:** the auto check runs only after a successful manual run, which needed consent. If consent is later withdrawn, the server refuses (`failed-precondition`) and the catch keeps it quiet.

- [ ] **Step 5: Type-check, lint, full suite, commit**

Run: `npx tsc --noEmit -p . 2>&1 | grep -E "find-bookings|FindBookingsRow|useCalendarAutoCheck|wallet\)/index|\(tabs\)/_layout" | head`
Expected: none.

Run: `npx eslint "app/(wallet)/find-bookings.tsx" components/wallet/FindBookingsRow.tsx hooks/useCalendarAutoCheck.ts hooks/useFindBookings.ts services/calendarBookings.ts "app/(wallet)/index.tsx" "app/(tabs)/_layout.tsx" 2>&1 | tail -4`
Expected: no new errors.

Run: `npx jest 2>&1 | tail -4`
Expected: all suites pass.

```bash
git add "app/(wallet)" components/wallet/FindBookingsRow.tsx hooks/useCalendarAutoCheck.ts "app/(tabs)/_layout.tsx"
git commit -m "feat(find-bookings): Find my bookings screen, wallet row and empty-state action, daily re-check"
```

---

### Task 6: Disclosures and docs

**Files:**
- Modify: `hosting/privacy.html` (calendar paragraph)
- Modify: `CLAUDE.md` (Smart import bullet → Find my bookings; Environment table unchanged)

- [ ] **Step 1: Privacy policy**

Run: `grep -n "Forwarded emails (Supernova Pro)" hosting/privacy.html`. Add a list item right after that `<li>…</li>`:

```html
    <li><strong>Calendar (Find my bookings, Supernova Pro):</strong> if you allow calendar access and tap Find my bookings, the app reads your calendar on your phone and sends only upcoming events that look like travel — their title, times, place and notes — to our server and Google Gemini to turn them into wallet bookings. Supernova's own calendar and every other event stay on your phone. We never change your calendar, and we don't keep the events themselves — only the bookings added to your wallet. You can turn the daily check off on the Find my bookings screen, or turn off calendar access in your phone's settings.</li>
```

- [ ] **Step 2: CLAUDE.md**

Append to the end of the **Smart import** text (inside the Email import bullet, which ends with `…an email that changes nothing sends no push`):

```
. **Find my bookings** (same spec; pure `utils/calendarBookings.ts`, `functions/src/calendarImport.ts`; callable `importCalendarBookings` in `calendarImportFunctions.ts`; app `services/calendarBookings.ts`, `hooks/useFindBookings`, `hooks/useCalendarAutoCheck` (tabs layout), `app/(wallet)/find-bookings.tsx`, `components/wallet/FindBookingsRow`) — Gmail/Apple Mail put bookings in the phone's calendar; `expo-calendar` (read only; Android `WRITE_CALENDAR` blocked) reads upcoming (≤ 12 months) travel-looking events, **never Supernova's own subscribed calendar** (`isOurCalendar`, our domains), ≤ 60 a run, only title/times/place/notes; already-sent events remembered per account (`calendarSent:{uid}`, id + last modified). Server: consent purpose `calendar` (consent **v5**), Pro, ≤ 3 runs a day (`usage_quotas/{uid}/calendarImports/{day}`), one Gemini call → `bookingsFromParse` (cap 30) → `planImport` with `source: 'calendar'` (trust rule 6: fill blanks only, never change or cancel; never stamps `lastImportSentAtMs`) in the per-person `importLock` transaction → `matchOne`. Free accounts get the phone's own count ("Found N … · Unlock with Pro"), no AI call. Optional daily re-check on app open after the first run
```

- [ ] **Step 3: Commit**

```bash
git add hosting/privacy.html CLAUDE.md
git commit -m "docs: find my bookings (privacy policy, CLAUDE.md)"
```

---

## Self-review notes

- **Spec coverage:**

  | Spec item | Task |
  |---|---|
  | Explainer, permission, events picked on the phone with exclusions, window and cap | 1, 4, 5 |
  | Callable, consent v5, Gemini, Smart import with the calendar source | 2, 3 |
  | Result summary | 1, 5 |
  | Repeat runs: once a day, only unsent events, switch | 4, 5 |
  | Pro + free count + paywall | 3, 4 |
  | Limits | 2, 3 |
  | Privacy policy | 6 |
  | App Privacy / Play Data safety / App Review notes | at submission time, not code |
  | iOS / Android permissions | 4 |

  The Home card from the spec is deferred: see the ruling below.
- **Ruling (plan-level): the switch lives on the Find my bookings screen**, not in Settings → Wallet.
  - Why: Settings has no Wallet section, and the switch belongs beside the action it repeats.
  - Cost if wrong: one more place to look.
- **Ruling (plan-level): the one-time Home card from the spec is not in this plan.**
  - Why: the wallet row and empty state are the main ways in, and a Home card competes with Home's existing cards.
  - Cost if wrong: less discovery. It can follow as a small change.
- **Ruling (plan-level): calendar imports never stamp `lastImportSentAtMs`.** The calendar has no email time.
- **Ruling (plan-level): free accounts get the phone's own count of travel events**, not a server-side count. That keeps the AI cost at zero for free accounts.
