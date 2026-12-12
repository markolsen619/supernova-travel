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
