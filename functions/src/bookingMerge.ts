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

/** Several saved bookings fit (two travellers on one order): the one agreeing on the most details, seat first. */
const FIT_FIELDS = ['seat', 'seat', 'departureLocalTime', 'time', 'fromPlace', 'toPlace', 'boardingGroup', 'title'];
function bestFit(cands: Saved[], incoming: Record<string, any>): Saved | null {
  let best: Saved | null = null; let bestScore = -1;
  for (const c of cands) {
    const score = FIT_FIELDS.reduce((n, f) => n + (incoming[f] && c.data[f] === incoming[f] ? 1 : 0), 0);
    if (score > bestScore) { best = c; bestScore = score; }
  }
  return best;
}

export function matchBooking(incoming: { collection: Collection; data: Record<string, any> }, wallet: Saved[], used: Set<string>): Match {
  const candidates = wallet.filter((s) => s.collection === incoming.collection && !used.has(s.id));
  if (incoming.collection === 'boarding_passes') {
    const fn = normFlight(incoming.data.flightNumber);
    const ms = Date.parse(incoming.data.departureTime ?? '');
    if (!fn || !Number.isFinite(ms)) return { kind: 'new' };
    const hits = candidates.filter((s) => normFlight(s.data.flightNumber) === fn && Math.abs(Date.parse(s.data.departureTime ?? '') - ms) <= 18 * 3_600_000);
    const hit = bestFit(hits, incoming.data);
    return hit ? { kind: 'sure', id: hit.id } : { kind: 'new' };
  }
  const kind = kindKey('reservations', incoming.data);
  const code = normCode(incoming.data.confirmationCode);
  const sameKind = candidates.filter((s) => kindKey('reservations', s.data) === kind && sameWhen(kind, s.data, incoming.data));
  if (code) {
    const sure = bestFit(sameKind.filter((s) => normCode(s.data.confirmationCode) === code), incoming.data);
    if (sure) return { kind: 'sure', id: sure.id };
  }
  const probably = sameKind.find((s) => {
    const other = normCode(s.data.confirmationCode);
    if (code && other && code !== other) return false; // two codes that differ: two bookings
    return shareWord(s.data.title, incoming.data.title) || sameCity(s.data.placeCity, incoming.data.placeCity);
  });
  return probably ? { kind: 'probably', id: probably.id } : { kind: 'new' };
}

export type Source = 'email' | 'calendar';
export type EmailKind = 'confirmation' | 'reminder' | 'change' | 'cancellation';
export interface FieldChange { field: string; from: unknown; to: unknown }
export interface HistoryEntry { atMs: number; sentAtMs: number; source: Source; changes: FieldChange[]; undone?: boolean }
export interface MergeResult { update: Record<string, unknown>; filled: FieldChange[]; changed: FieldChange[]; suggested: string[]; cancelled: boolean; stale: boolean }

export const HISTORY_KEEP = 20;

/** What an import may set — never owner, trip link, title, type, status or Wallet state. */
export const MERGE_FIELDS: Record<Collection, string[]> = {
  boarding_passes: ['airline', 'origin', 'originCity', 'destination', 'destinationCity', 'departureTime', 'arrivalTime',
    'seat', 'boardingGroup', 'gate', 'terminal', 'localDate', 'placeCity', 'placeCountryCode', 'originCountryCode',
    // The airline's real pass after a confirmation brings the scannable barcode (as emailPassUpdate did, 2026-10-24).
    'barcode', 'barcodeFormat'],
  reservations: ['confirmationCode', 'checkIn', 'checkOut', 'address', 'time', 'placeCity', 'placeCountryCode', 'operator',
    'fromPlace', 'toPlace', 'departureLocalTime', 'arrivalLocalTime', 'seat', 'originCity', 'originCountryCode'],
};

const empty = (v: unknown) => v === undefined || v === null || v === '';
const INSTANTS = new Set(['departureTime', 'arrivalTime']);
/** Equal values — an instant is equal however it's written ("14:10Z" = "15:10+01:00"). */
function same(field: string, a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (INSTANTS.has(field) && typeof a === 'string' && typeof b === 'string') {
    const x = Date.parse(a); const y = Date.parse(b);
    return Number.isFinite(x) && x === y;
  }
  return false;
}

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
    if (same(field, from, to)) continue;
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
    if (same(k, now, suggestions[k]) && !out.suggested.includes(k)) { delete suggestions[k]; suggestionsTouched = true; }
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

/**
 * What one import does (final review 2026-12-12): each incoming booking updates the saved one it's surely about, or is
 * created — stamped with the email's time (so an older email can't win later), marked possibly-the-same when unsure, and a
 * "cancellation" we have no booking for is kept as a cancelled booking rather than dropped (a confirmation mentioning
 * "free cancellation" must never be lost; the person sees Remove / Keep).
 */
export function planImport(
  docs: { collection: Collection; data: Record<string, any>; emailKind: EmailKind }[], wallet: Saved[],
  o: { sentAtMs: number; nowMs: number; source?: Source },
): { updates: { id: string; collection: Collection; index: number; result: MergeResult }[]; creates: { collection: Collection; index: number; data: Record<string, unknown>; probably: boolean }[] } {
  const used = new Set<string>();
  const updates: { id: string; collection: Collection; index: number; result: MergeResult }[] = [];
  const creates: { collection: Collection; index: number; data: Record<string, unknown>; probably: boolean }[] = [];
  const source = o.source ?? 'email';

  if (source === 'calendar') {
    // Rule 6: the calendar fills, never adds a copy (final review I2, I9). A sure or probable match fills that booking — saved
    // or made earlier in this run — and several events about one booking (check-in and check-out, two calendars) end as one.
    const pool: Saved[] = [...wallet];
    const working = new Map<string, Record<string, any>>();
    const updateAt = new Map<string, number>();
    docs.forEach((d, index) => {
      const m = matchBooking({ collection: d.collection, data: d.data }, pool, new Set());
      if (m.kind === 'new') {
        const id = `new:${creates.length}`;
        const data = { ...d.data };
        creates.push({ collection: d.collection, index, data, probably: false });
        pool.push({ id, collection: d.collection, data });
        return;
      }
      if (m.id.startsWith('new:')) {
        const data = creates[Number(m.id.slice(4))].data;
        for (const [k, v] of Object.entries(d.data)) if (empty(data[k]) && !empty(v)) data[k] = v;
        return;
      }
      const base = working.get(m.id) ?? pool.find((w) => w.id === m.id)!.data;
      const result = mergeWrite(d.collection, base, d.data, { source, emailKind: 'confirmation', sentAtMs: o.sentAtMs, nowMs: o.nowMs });
      working.set(m.id, { ...base, ...result.update });
      const at = updateAt.get(m.id);
      if (at === undefined) {
        updateAt.set(m.id, updates.length);
        updates.push({ id: m.id, collection: d.collection, index, result });
      } else {
        const prev = updates[at].result;
        updates[at] = { ...updates[at], result: { ...prev, update: { ...prev.update, ...result.update }, filled: [...prev.filled, ...result.filled], suggested: [...prev.suggested, ...result.suggested] } };
      }
    });
    return { updates, creates };
  }

  docs.forEach((d, index) => {
    const m = matchBooking({ collection: d.collection, data: d.data }, wallet, used);
    if (m.kind === 'sure') {
      used.add(m.id);
      const saved = wallet.find((w) => w.id === m.id)!;
      updates.push({ id: m.id, collection: d.collection, index, result: mergeWrite(d.collection, saved.data, d.data, { source, emailKind: d.emailKind, sentAtMs: o.sentAtMs, nowMs: o.nowMs }) });
      return;
    }
    if (m.kind === 'probably') used.add(m.id);
    creates.push({
      collection: d.collection, index, probably: m.kind === 'probably',
      data: {
        ...d.data, lastImportSentAtMs: o.sentAtMs,
        ...(m.kind === 'probably' ? { possibleDuplicateOf: m.id } : {}),
        ...(d.emailKind === 'cancellation' ? { cancelledByImport: { sentAtMs: o.sentAtMs } } : {}),
      },
    });
  });
  return { updates, creates };
}
