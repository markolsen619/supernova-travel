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
  // One email that lists two tickets lists two travellers (one "For: Mark", one "For: Kelly"), never a duplicate.
  if (x.data.emailImportId && x.data.emailImportId === y.data.emailImportId) return null;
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

/** Which of two bookings a merge keeps: the one with more filled in (the server's pickKeeper; ties keep the first). */
export function mergeOrder(a: { id: string } & object, b: { id: string } & object): { keepId: string; dropId: string } {
  const filled = (o: object) => Object.values(o).filter((v) => v !== undefined && v !== null && v !== '').length;
  return filled(b) > filled(a) ? { keepId: b.id, dropId: a.id } : { keepId: a.id, dropId: b.id };
}
