/**
 * Sunrise, sunset and the evening golden hour, worked out on the phone (spec 2026-12-23). NOAA's solar position
 * formulas; sunrise and sunset agree with MET Norway within a minute. Golden hour runs from the sun 6° up to sunset.
 */
import { offsetMinutes } from '@/utils/airportTime';
import { cityTimeZone } from '@/utils/cityTimeZone';

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const MS_PER_DEGREE = 240_000; // the Earth turns 1° in 4 minutes
const HORIZON = -0.833; // refraction and the sun's radius
const GOLDEN = 6;

/** The sun stays 'above' or 'below' an altitude all day, or crosses it at a moment (ms). */
export type Crossing = number | 'above' | 'below';
export interface SunTimes { sunrise: Crossing; golden: Crossing; sunset: Crossing }

/** The sun's declination (radians) and the equation of time (minutes). */
function sunAt(ms: number): { declination: number; equation: number } {
  const t = (ms / DAY_MS + 2440587.5 - 2451545) / 36525;
  const meanLongitude = (280.46646 + t * (36000.76983 + t * 0.0003032)) % 360;
  const anomaly = 357.52911 + t * (35999.05029 - 0.0001537 * t);
  const eccentricity = 0.016708634 - t * (0.000042037 + 0.0000001267 * t);
  const centre = Math.sin(anomaly * RAD) * (1.914602 - t * (0.004817 + 0.000014 * t))
    + Math.sin(2 * anomaly * RAD) * (0.019993 - 0.000101 * t)
    + Math.sin(3 * anomaly * RAD) * 0.000289;
  const omega = 125.04 - 1934.136 * t;
  const longitude = meanLongitude + centre - 0.00569 - 0.00478 * Math.sin(omega * RAD);
  const tilt = 23 + (26 + (21.448 - t * (46.815 + t * (0.00059 - t * 0.001813))) / 60) / 60 + 0.00256 * Math.cos(omega * RAD);
  const declination = Math.asin(Math.sin(tilt * RAD) * Math.sin(longitude * RAD));
  const y = Math.tan((tilt * RAD) / 2) ** 2;
  const equation = (4 / RAD) * (y * Math.sin(2 * meanLongitude * RAD)
    - 2 * eccentricity * Math.sin(anomaly * RAD)
    + 4 * eccentricity * y * Math.sin(anomaly * RAD) * Math.cos(2 * meanLongitude * RAD)
    - 0.5 * y * y * Math.sin(4 * meanLongitude * RAD)
    - 1.25 * eccentricity * eccentricity * Math.sin(2 * anomaly * RAD));
  return { declination, equation };
}

/** The solar noon nearest to 12:00 on this date's clock; a zone can sit a day away from its longitude (Kiritimati). */
function solarNoon(date: string, lng: number, zone: string): number {
  const [y, m, d] = date.split('-').map(Number);
  const wall = Date.UTC(y, m - 1, d, 12);
  const clockNoon = wall - offsetMinutes(wall, zone) * 60_000;
  let t = wall - lng * MS_PER_DEGREE;
  t += Math.round((clockNoon - t) / DAY_MS) * DAY_MS;
  return t - sunAt(t).equation * 60_000;
}

function crossing(noon: number, lat: number, altitude: number, side: -1 | 1): Crossing {
  let t = noon;
  for (let i = 0; i < 4; i++) { // the sun moves while the day goes on: ask again at the time just found
    const { declination } = sunAt(t);
    const c = (Math.sin(altitude * RAD) - Math.sin(lat * RAD) * Math.sin(declination)) / (Math.cos(lat * RAD) * Math.cos(declination));
    if (c > 1) return 'below';
    if (c < -1) return 'above';
    t = noon + (side * Math.acos(c) / RAD) * MS_PER_DEGREE;
  }
  return t;
}

export function sunTimes(date: string, lat: number, lng: number, zone: string): SunTimes {
  const noon = solarNoon(date, lng, zone);
  return { sunrise: crossing(noon, lat, HORIZON, -1), golden: crossing(noon, lat, GOLDEN, 1), sunset: crossing(noon, lat, HORIZON, 1) };
}

/** Minutes after midnight → "4:14 PM". Times past midnight wrap: 1444 → "12:04 AM". */
export function clockLabel(minutes: number): string {
  const m = ((Math.round(minutes) % 1440) + 1440) % 1440;
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
}

/** Minutes from the start of `date` on the zone's clock; more than 1440 is after midnight. */
export function minutesInto(date: string, ms: number, zone: string): number {
  const [y, m, d] = date.split('-').map(Number);
  return (ms + offsetMinutes(ms, zone) * 60_000 - Date.UTC(y, m - 1, d)) / 60_000;
}

/** The calendar day in `zone` at `ms`. */
export function dayInZone(ms: number, zone: string): string {
  return new Date(ms + offsetMinutes(ms, zone) * 60_000).toISOString().slice(0, 10);
}

/** The line under a day's heading: "Golden hour 4:14 PM · Sunset 4:53 PM". */
export function eveningLine(date: string, sun: SunTimes, zone: string): string {
  const at = (ms: number) => clockLabel(minutesInto(date, ms, zone));
  if (sun.sunset === 'below') return "The sun doesn't rise";
  const end = sun.sunset === 'above' ? "The sun doesn't set" : `Sunset ${at(sun.sunset)}`;
  if (sun.golden === 'above') return end;
  return `${sun.golden === 'below' ? 'Low golden light all day' : `Golden hour ${at(sun.golden)}`} · ${end}`;
}

export interface SunPlace { countryCode?: string | null; lat?: number | null; lng?: number | null }

/** The evening line for a city's day, from today on in the city's own zone; null when anything needed is missing. */
export function goldenHourLine(place: SunPlace, date: string | null, nowMs: number): string | null {
  if (!date || typeof place.lat !== 'number' || typeof place.lng !== 'number') return null;
  const zone = cityTimeZone(place.countryCode, place.lat, place.lng);
  if (!zone || date < dayInZone(nowMs, zone)) return null;
  return eveningLine(date, sunTimes(date, place.lat, place.lng, zone), zone);
}
