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

/**
 * The bookings that may decide a trip's legs: linked to it, owned by a member, and shared with the trip — a booking
 * its owner kept off the trip (`sharedWithTrip: false`, as sharedBookings.sharedTripId reads it) never shows.
 */
export function legBookings(docs: LegBooking[], tripId: string, members: Set<string>): LegBooking[] {
  return docs.filter((b) => b.data.sharedWithTrip !== false && b.data.tripId === tripId && members.has(b.data.ownerUid));
}
