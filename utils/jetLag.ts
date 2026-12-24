/**
 * The jet lag card in Before you go (spec 2026-12-23). Pure. The body clock's low point is about 4 AM at home for
 * someone who sleeps 11 PM to 7 AM: daylight in the hours after it moves the clock earlier, daylight before it moves
 * the clock later. General guidance; nothing here mentions medication or supplements.
 */
import { airportZone, flightClock, offsetMinutes } from '@/utils/airportTime';
import { cityTimeZone, usableZone } from '@/utils/cityTimeZone';
import { daysBetween, tripSpan, type SpanTrip } from '@/utils/homeState';
import { addDays } from '@/utils/pastTrip';
import { minutesInto, sunTimes, type Crossing, type SunPlace } from '@/utils/sunTimes';
import type { TripBooking } from '@/utils/bookingDays';

const MIN_HOURS = 3;
const MIN_DAYS = 3;
const EAST_LIMIT = 9.5; // further east than this, going the long way round is quicker
const LOW_POINT = 4;
const WAKE = 7;
const BED = 23;
const LISTED = ['First full day', 'Second full day', 'Third full day'];

export const JET_LAG_FOOTER = "Based on sleeping 11 PM to 7 AM. General guidance, not medical advice. Don't drive when you're sleepy.";

export interface JetLagRow { label: string; text: string }
export interface JetLagPlan { title: string; rows: JetLagRow[] }
export interface JetLagTrip extends SpanTrip { destination: SunPlace & { name: string } }

type Window = [from: number, to: number];

/** Hours the destination's clock is ahead of home's on a date (negative = behind), at noon UTC. */
export function clockDifference(home: string, away: string, date: string): number {
  const at = Date.parse(`${date}T12:00:00Z`);
  return (offsetMinutes(at, away) - offsetMinutes(at, home)) / 60;
}

/** The shorter way round the day: 17 hours ahead is a 7-hour shift later. Over −12, up to 12. */
export function shiftHours(difference: number): number {
  const d = ((difference % 24) + 24) % 24;
  return d > 12 ? d - 24 : d;
}

export const movesEarlier = (shift: number) => shift > 0 && shift <= EAST_LIMIT;

/** The low point on full day `k` (0 = the first), in hours on the destination's clock; null once it is back at 4 AM. */
export function lowPoint(shift: number, k: number): number | null {
  if (movesEarlier(shift)) {
    const low = LOW_POINT + shift - k;
    return low > LOW_POINT ? low : null;
  }
  const low = LOW_POINT + shift + 1.5 * k;
  return low < (shift > 0 ? LOW_POINT + 24 : LOW_POINT) ? low : null;
}

/** The longest part of a window that falls inside today, rounded to half hours; null when shorter than `least`. */
function within(window: Window, open: Window, least: number): Window | null {
  let best: Window | null = null;
  for (const day of [-24, 0, 24]) {
    const from = Math.round(Math.max(window[0] + day, open[0]) * 2) / 2;
    const to = Math.round(Math.min(window[1] + day, open[1]) * 2) / 2;
    if (to - from >= least && (!best || to - from > best[1] - best[0])) best = [from, to];
  }
  return best;
}

/** 15 → "3 PM", 15.5 → "3:30 PM". */
const hourLabel = (h: number) => `${Math.floor(h) % 12 || 12}${h % 1 ? ':30' : ''} ${h % 24 < 12 ? 'AM' : 'PM'}`;

/** What to do about daylight on full day `k`, given that day's sunrise and sunset in hours on the city's clock. */
export function daylightAdvice(shift: number, k: number, daylight: Window): string {
  const anytime = 'Get outside in daylight whenever you like.';
  const low = lowPoint(shift, k);
  if (low === null) return anytime;
  const open: Window = [Math.max(daylight[0], WAKE), Math.min(daylight[1], BED)];
  const earlier = movesEarlier(shift);
  const get = within(earlier ? [low + 2, low + 7] : [low - 9, low - 2], open, 1);
  const avoid = within(earlier ? [low - 3, low + 2] : [low, low + 6], open, 3);
  if (!get && !avoid) return anytime;
  const light = get ? `Get daylight ${hourLabel(get[0])} – ${hourLabel(get[1])}.` : '';
  if (!avoid) return light;
  if (get && avoid[1] === get[0]) return `${light} Before that, from ${hourLabel(avoid[0])}, wear sunglasses or stay in.`;
  const shade = `From ${hourLabel(avoid[0])} to ${hourLabel(avoid[1])}, wear sunglasses or stay in.`;
  return get ? `${light} ${shade}` : shade;
}

/** 9 → "9 hours", 10.5 → "10½ hours", 5.75 → "5¾ hours". */
function hoursLabel(hours: number): string {
  const whole = Math.floor(hours);
  const part = { 0.25: '¼', 0.5: '½', 0.75: '¾' }[hours - whole] ?? '';
  return `${whole}${part} hours`;
}

/**
 * The zone the traveler's body is on. Their own first flight says it best: other members may leave from elsewhere,
 * and a flight after the first day says nothing about home. Without one it's the phone's zone, saved (`remember`)
 * because the phone changes zone on landing. Until two days before the trip the phone's current zone replaces a saved
 * one, which may date from another trip; after that a saved zone stays, since the phone may be on its way.
 */
export function homeZone(o: { bookings: TripBooking[]; start: string; today: string; remembered: string | null; phone: string | null }): { zone: string | null; remember: string | null } {
  const first = o.bookings
    .flatMap((b) => (b.kind === 'boarding_pass' && !b.sharedBy && b.item.status !== 'cancelled' && Number.isFinite(Date.parse(b.item.departureTime)) ? [b.item] : []))
    .sort((x, y) => Date.parse(x.departureTime) - Date.parse(y.departureTime))[0];
  const leaves = first ? flightClock(first.departureTime, first.origin)?.date : null;
  const flight = first && leaves && leaves <= o.start ? usableZone(airportZone(first.origin)) : null;
  const kept = usableZone(o.remembered);
  const phone = o.today <= addDays(o.start, -2) || (!kept && o.today < o.start) ? usableZone(o.phone) : null;
  return { zone: flight ?? phone ?? kept, remember: phone === kept ? null : phone };
}

/** The card's words, or null when there's nothing to say or something needed is missing. */
export function jetLagPlan(trip: JetLagTrip, home: string | null, today: string, isMember: boolean): JetLagPlan | null {
  const { start, end } = tripSpan(trip);
  const { name, countryCode, lat, lng } = trip.destination;
  if (!isMember || !home || !start || !end || typeof lat !== 'number' || typeof lng !== 'number') return null;
  const length = daysBetween(start, end) + 1;
  if (length < MIN_DAYS || today > end || today > addDays(start, 3)) return null;
  const away = cityTimeZone(countryCode, lat, lng);
  if (!away) return null;
  const difference = clockDifference(home, away, start);
  const shift = shiftHours(difference);
  if (Math.abs(shift) < MIN_HOURS) return null;

  const rows: JetLagRow[] = [];
  const nights = Math.min(3, daysBetween(today, start));
  if (nights > 0) {
    const way = movesEarlier(shift) ? 'earlier' : 'later';
    rows.push({ label: 'Before you leave', text: nights === 1 ? `Tonight, go to bed an hour ${way}.` : `For ${nights} nights, go to bed an hour ${way} each night.` });
  }
  rows.push({ label: 'The day you arrive', text: 'Stay up until about 10 PM. If you nap, keep it under 30 minutes.' });
  for (let k = 0; k < Math.min(LISTED.length, length - 1); k++) {
    const date = addDays(start, k + 1);
    const sun = sunTimes(date, lat, lng, away);
    if (sun.sunset === 'below') continue; // polar night: no daylight to plan with
    const hour = (c: Crossing, otherwise: number) => (typeof c === 'number' ? minutesInto(date, c, away) / 60 : otherwise);
    rows.push({ label: LISTED[k], text: daylightAdvice(shift, k, [hour(sun.sunrise, 0), hour(sun.sunset, 24)]) });
  }
  return { title: `${name} is ${hoursLabel(Math.abs(difference))} ${difference > 0 ? 'ahead' : 'behind'}`, rows };
}
