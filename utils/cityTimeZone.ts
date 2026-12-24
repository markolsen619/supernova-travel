/**
 * A city's time zone from its country and position (spec 2026-12-23, golden hour and jet lag). Pure; no network.
 * The country decides when it has one zone; otherwise tz-lookup's answer counts only if it keeps the same clock as one
 * of the country's zones, which stops a border city from taking the neighbour's time.
 */
import tzLookup from '@photostructure/tz-lookup';
import { COUNTRY_ZONES } from '@/data/countryZones';
import { offsetMinutes } from '@/utils/airportTime';

/** Renamed zones: a phone's own list may be older or newer than ours. */
const RENAMED: [string, string][] = [
  ['Europe/Kyiv', 'Europe/Kiev'],
  ['Asia/Kolkata', 'Asia/Calcutta'],
  ['Asia/Ho_Chi_Minh', 'Asia/Saigon'],
  ['Asia/Kathmandu', 'Asia/Katmandu'],
  ['Asia/Yangon', 'Asia/Rangoon'],
  ['America/Nuuk', 'America/Godthab'],
  ['America/Ciudad_Juarez', 'America/Ojinaga'],
  ['Pacific/Kanton', 'Pacific/Enderbury'],
  ['Atlantic/Faroe', 'Atlantic/Faeroe'],
];

const knownHere = (zone: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: zone });
    return true;
  } catch {
    return false;
  }
};

/** The zone under a name this phone knows, or null. */
export function usableZone(zone: string | null | undefined, known: (zone: string) => boolean = knownHere): string | null {
  if (!zone) return null;
  if (known(zone)) return zone;
  const pair = RENAMED.find((p) => p.includes(zone));
  const other = pair?.find((z) => z !== zone);
  return other && known(other) ? other : null;
}

const JANUARY = Date.UTC(2027, 0, 15, 12);
const JULY = Date.UTC(2027, 6, 15, 12);
const clocks = new Map<string, string | null>();

/** The zone's winter and summer offsets, or null when the phone doesn't know the zone. */
function clockOf(zone: string): string | null {
  if (!clocks.has(zone)) {
    const usable = usableZone(zone);
    clocks.set(zone, usable ? `${offsetMinutes(JANUARY, usable)},${offsetMinutes(JULY, usable)}` : null);
  }
  return clocks.get(zone) ?? null;
}

function lookUp(lat: number, lng: number): string | null {
  try {
    return tzLookup(lat, lng);
  } catch {
    return null; // it throws on a position off the map
  }
}

export function cityTimeZone(countryCode: string | null | undefined, lat: number | null | undefined, lng: number | null | undefined): string | null {
  const country = (countryCode ?? '').trim().toUpperCase();
  if (country === 'CN') return usableZone('Asia/Shanghai'); // one official time, Xinjiang included
  const zones = COUNTRY_ZONES[country];
  if (zones?.length === 1) return usableZone(zones[0][0]);
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  const found = lookUp(lat, lng);
  if (!zones) return usableZone(found);
  const clock = found ? clockOf(found) : null;
  if (clock && zones.some(([z]) => clockOf(z) === clock)) return usableZone(found);
  const away = ([, zLat, zLng]: [string, number, number]) => Math.hypot(zLat - lat, zLng - lng);
  return usableZone([...zones].sort((a, b) => away(a) - away(b))[0][0]);
}
