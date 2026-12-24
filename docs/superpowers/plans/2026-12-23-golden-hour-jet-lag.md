# Golden Hour and Jet Lag Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Show golden hour and sunset on each trip day, and a jet lag card in Before you go when the time difference is 3 hours or more.

**Architecture:** Everything is computed on the phone, in three pure modules with one job each.
- **`utils/cityTimeZone.ts`:** a city's time zone, from a generated country table plus `@photostructure/tz-lookup`.
- **`utils/sunTimes.ts`:** sunrise, golden hour and sunset (NOAA's formulas), and the one line of text a day shows.
- **`utils/jetLag.ts`:** where home is, which way the body clock should move, and the card's rows.
- **Screens:** `GoldenHourLine` joins the day notice on the trip page and Home's Today card; `useJetLag` remembers the home zone on the phone and feeds `JetLagCard`, first in the Before you go sheet.

**Tech Stack:** TypeScript, React Native (Expo 54), AsyncStorage, `@photostructure/tz-lookup` 11.8.0 (new; CC0, plain JS), Jest (pure tests).

**Spec:** `docs/superpowers/specs/2026-12-23-golden-hour-jet-lag-design.md`

## Global Constraints

**What it may do:**
- Free. No server, notifications, AI or location permission. Nothing is sent anywhere, so no privacy policy change.
- Nothing about medication or supplements, melatonin included.
- Times are on the **city's own clock**, in `en-US` format ("4:14 PM").
- If anything needed is missing (dates, a position, a zone the phone knows), show nothing. Never guess.

**Golden hour:**
- Evening only: from the sun 6° up until sunset. Sunrise and sunset are at −0.833°.
- For everyone who can see the day; dated days from today on, in the city's zone.
- Five wordings: "Golden hour 4:14 PM · Sunset 4:53 PM"; "Low golden light all day · Sunset 3:36 PM"; "Golden hour 10:35 PM · The sun doesn't set"; "The sun doesn't set"; "The sun doesn't rise".

**Jet lag card:**
- Members only; the trip has dates and spans ≥ 3 calendar days; the difference is ≥ 3 hours; today is no later than the trip's fourth day. The destination is the trip's first city.
- The home zone is kept in AsyncStorage as `jetLagHome:{tripId}`, on this phone only.
- The title states the clock difference; the advice uses the shorter way round, and east beyond 9.5 hours moves later.
- Footer, word for word: "Based on sleeping 11 PM to 7 AM. General guidance, not medical advice. Don't drive when you're sleepy."
- Home's eSIM line is unchanged.

**Code:** `@/` imports; colours through `useTheme()`; no hex in `StyleSheet.create`; pure logic in `utils/`; no emoji.

**Order:** this plan runs first, then `2026-12-23-airport-transfers.md`, then `2026-12-23-reserve-a-table.md`. The later two edit the same screens on top of it.

## Review Focus

1. **A trip opened while abroad on another one.** Home must be the place they left, not where they're standing. Pinned in Task 3 (`follows the phone until two days before, so a trip opened while abroad on another one is right by the time it matters`).
2. **The phone changes zone on landing, or on a layover.** The card must not vanish or switch home. Pinned in Task 3 (`keeps the remembered zone from the day before, when the phone may already be on the way`, `never takes the phone’s zone once the trip has started`).
3. **A sunset after midnight** (Reykjavik in June). It belongs to the evening before, and must not read as tomorrow's or disappear. Pinned in Task 2 (`shows a sunset after midnight on the evening it belongs to`).
4. **A border city, or all of China.** The time must be the country's own clock, not the neighbour's. Pinned in Task 1 (`doesn't take the neighbour's time in a border city`, `keeps all of China on Beijing time, Xinjiang included`).
5. **Advice that would send someone outside at 5 AM, or after sunset.** Pinned in Task 3 (`never sends anyone out before 7 AM, however early the sun is up`, `lists no days when the sun never rises`).

Known and not tested: trip dates moved after home was remembered (the old zone stays until the phone's next look, which is right unless they've also moved house); and an app left open past midnight, where the line updates when the screen next redraws.

---

### Task 1: A city's time zone

**Files:**
- Modify: `package.json`, `package-lock.json` (new dependency), `utils/airportTime.ts` (one `export`)
- Create: `scripts/build-country-zones.mjs`, `data/countryZones.ts` (generated), `utils/cityTimeZone.ts`
- Test: `__tests__/utils/cityTimeZone.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces:
  - `offsetMinutes(ms: number, zone: string): number`, now exported from `utils/airportTime.ts`
  - `COUNTRY_ZONES: Record<string, [zone: string, lat: number, lng: number][]>`
  - `usableZone(zone, known?)`: the name this phone knows, or null
  - `cityTimeZone(countryCode, lat, lng): string | null`

- [ ] **Step 1: Add the dependency**

Run: `npm install --save-exact @photostructure/tz-lookup@11.8.0`

Expected: one package added; `package.json` gains `"@photostructure/tz-lookup": "11.8.0"`. `postinstall` runs `patch-package` and reports every patch applied. `git diff --stat` shows only `package.json` and `package-lock.json`.

- [ ] **Step 2: Write the failing test**

`__tests__/utils/cityTimeZone.test.ts`:

```ts
import { cityTimeZone, usableZone } from '@/utils/cityTimeZone';
import { offsetMinutes } from '@/utils/airportTime';

/** Zones that keep the same clock are the same answer. */
const winterSummer = (zone: string | null) => (zone ? [Date.UTC(2027, 0, 15), Date.UTC(2027, 6, 15)].map((t) => offsetMinutes(t, zone) / 60) : null);

describe('cityTimeZone', () => {
  it('gives a one-zone country its zone, even without a position', () => {
    expect(cityTimeZone('JP', 35.0116, 135.7681)).toBe('Asia/Tokyo');
    expect(cityTimeZone('jp', null, null)).toBe('Asia/Tokyo');
  });
  it('keeps all of China on Beijing time, Xinjiang included', () => {
    expect(cityTimeZone('CN', 43.8256, 87.6168)).toBe('Asia/Shanghai');
  });
  it('finds the zone inside a country with several', () => {
    expect(winterSummer(cityTimeZone('US', 40.7128, -74.006))).toEqual([-5, -4]);
    expect(winterSummer(cityTimeZone('US', 21.307, -157.858))).toEqual([-10, -10]);
    expect(winterSummer(cityTimeZone('PT', 32.6507, -16.9084))).toEqual([0, 1]); // Madeira
    expect(winterSummer(cityTimeZone('ES', 28.1235, -15.4363))).toEqual([0, 1]); // Gran Canaria
  });
  it('keeps Arizona off daylight saving', () => {
    expect(winterSummer(cityTimeZone('US', 33.4484, -112.074))).toEqual([-7, -7]);
  });
  it("doesn't take the neighbour's time in a border city", () => {
    // Tijuana follows California; tz-lookup alone may answer with either side of the fence.
    expect(winterSummer(cityTimeZone('MX', 32.5149, -117.0382))).toEqual([-8, -7]);
    // Tornio (Finland) sits on the Swedish border.
    expect(winterSummer(cityTimeZone('FI', 65.8481, 24.1466))).toEqual([2, 3]);
  });
  it("uses the country's nearest zone when the lookup lands in another country", () => {
    // A San Diego position filed under Portugal: Portugal's nearest zone to it is the Azores.
    expect(winterSummer(cityTimeZone('PT', 32.7157, -117.1611))).toEqual([-1, 0]);
  });
  it('uses the position alone with no country, or one not in the table', () => {
    expect(winterSummer(cityTimeZone(null, 48.8566, 2.3522))).toEqual([1, 2]);
    expect(winterSummer(cityTimeZone('XK', 42.6629, 21.1655))).toEqual([1, 2]); // Kosovo
  });
  it('answers null rather than guess', () => {
    expect(cityTimeZone('US', null, null)).toBeNull();
    expect(cityTimeZone(null, null, null)).toBeNull();
    expect(cityTimeZone(null, 200, 500)).toBeNull();
    expect(cityTimeZone('US', NaN, NaN)).toBeNull();
  });
});

describe('usableZone', () => {
  it('tries the other name on a phone that only knows one', () => {
    expect(usableZone('Europe/Kyiv', (z) => z === 'Europe/Kiev')).toBe('Europe/Kiev');
    expect(usableZone('Europe/Kiev', (z) => z === 'Europe/Kyiv')).toBe('Europe/Kyiv');
  });
  it('answers null for a zone the phone has never heard of', () => {
    expect(usableZone('Mars/Olympus_Mons')).toBeNull();
    expect(usableZone('Europe/Kyiv', () => false)).toBeNull();
    expect(usableZone(null)).toBeNull();
  });
});
```

- [ ] **Step 3: Run it to make sure it fails**

Run: `npx jest __tests__/utils/cityTimeZone.test.ts --watchAll=false`

Expected: FAIL, "Cannot find module '@/utils/cityTimeZone'".

- [ ] **Step 4: Build the country table**

`scripts/build-country-zones.mjs`:

```js
#!/usr/bin/env node
/**
 * Builds data/countryZones.ts: each country's time zones with their reference city's position, for
 * utils/cityTimeZone.ts (spec 2026-12-23, golden hour and jet lag).
 *
 *   node scripts/build-country-zones.mjs [/usr/share/zoneinfo/zone.tab]
 *
 * Source: the tz database's zone.tab (public domain), on every Mac and Linux machine.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const src = process.argv[2] ?? '/usr/share/zoneinfo/zone.tab';
/** "+5026" / "-0740023" (degrees, minutes, maybe seconds) → degrees, one decimal. */
const degrees = (s) => {
  const digits = s.slice(1);
  const d = digits.length % 2 ? 3 : 2;
  const value = Number(digits.slice(0, d)) + Number(digits.slice(d, d + 2)) / 60;
  return Math.round((s[0] === '-' ? -value : value) * 10) / 10;
};
const table = {};
let n = 0;
for (const line of readFileSync(src, 'utf8').split('\n')) {
  if (!line || line.startsWith('#')) continue;
  const [country, position, zone] = line.split('\t');
  const m = /^([+-]\d+)([+-]\d+)$/.exec(position);
  if (!m) throw new Error(`Unreadable position: ${line}`);
  (table[country] ??= []).push([zone, degrees(m[1]), degrees(m[2])]);
  n++;
}
const sorted = Object.fromEntries(Object.keys(table).sort().map((c) => [c, table[c]]));
const body = `/** Generated by scripts/build-country-zones.mjs from the tz database's zone.tab (public domain) — ${n} zones. Do not edit by hand. */\nexport const COUNTRY_ZONES: Record<string, [zone: string, lat: number, lng: number][]> = ${JSON.stringify(sorted)};\n`;
writeFileSync('data/countryZones.ts', body);
console.log(`${n} zones in ${Object.keys(sorted).length} countries, ${body.length} bytes`);
```

Run: `node scripts/build-country-zones.mjs`

Expected: `418 zones in 247 countries, 14865 bytes`, and a new `data/countryZones.ts`. (Another Mac's tz database may be a release apart; a difference of a few zones is fine as long as the tests pass.)

- [ ] **Step 5: Export `offsetMinutes` and write the module**

`utils/airportTime.ts`:

```diff
@@ -21,7 +21,7 @@ export function airportZone(iata: string | null | undefined): string | null {
 const pad = (n: number) => String(n).padStart(2, '0');
 
 /** Offset of `zone` from UTC at `ms`, in minutes. */
-function offsetMinutes(ms: number, zone: string): number {
+export function offsetMinutes(ms: number, zone: string): number {
   const parts = new Intl.DateTimeFormat('en-US', {
     timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
   }).formatToParts(new Date(ms));
```

`utils/cityTimeZone.ts`:

```ts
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
```

- [ ] **Step 6: Run the test to make sure it passes**

Run: `npx jest __tests__/utils/cityTimeZone.test.ts --watchAll=false && npx tsc --noEmit`

Expected: 10 passed; no type errors.

- [ ] **Step 7: Commit**

```bash
git add package.json package-lock.json scripts/build-country-zones.mjs data/countryZones.ts utils/airportTime.ts utils/cityTimeZone.ts __tests__/utils/cityTimeZone.test.ts
git commit -m "feat(trips): a city’s time zone, worked out on the phone

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 2: Golden hour on each day

**Files:**
- Create: `utils/sunTimes.ts`, `components/ui/GoldenHourLine.tsx`
- Modify: `app/trip/[id].tsx` (import; the day `notice`, ~line 1276), `components/home/TodayCard.tsx`
- Test: `__tests__/utils/sunTimes.test.ts`

**Interfaces:**
- Consumes: `cityTimeZone` (Task 1), `offsetMinutes` (Task 1).
- Produces:
  - `Crossing = number | 'above' | 'below'`; `SunTimes { sunrise; golden; sunset }`
  - `sunTimes(date, lat, lng, zone)`, `clockLabel(minutes)`, `minutesInto(date, ms, zone)`, `dayInZone(ms, zone)`, `eveningLine(date, sun, zone)`
  - `SunPlace` (`countryCode`, `lat`, `lng`), `goldenHourLine(place, date, nowMs): string | null`
  - `GoldenHourLine({ countryCode, lat, lng, date })`

- [ ] **Step 1: Write the failing test**

The expected sunrise and sunset times are MET Norway's published ones, fetched 2026-12-23.

`__tests__/utils/sunTimes.test.ts`:

```ts
import { clockLabel, eveningLine, goldenHourLine, minutesInto, sunTimes } from '@/utils/sunTimes';

const CITIES: Record<string, [number, number, string]> = {
  Lisbon: [38.7167, -9.1333, 'Europe/Lisbon'],
  Kyoto: [35.0116, 135.7681, 'Asia/Tokyo'],
  Auckland: [-36.85, 174.76, 'Pacific/Auckland'],
  Honolulu: [21.307, -157.858, 'Pacific/Honolulu'],
  Reykjavik: [64.1466, -21.9426, 'Atlantic/Reykjavik'],
  'New York': [40.7128, -74.006, 'America/New_York'],
  Kiritimati: [1.87, -157.4, 'Pacific/Kiritimati'],
};
const line = (city: string, date: string) => {
  const [lat, lng, zone] = CITIES[city];
  return eveningLine(date, sunTimes(date, lat, lng, zone), zone);
};
/** "… · Sunset 6:57 PM" → minutes into the day. */
const minutes24 = (text: string) => {
  const [, h, m, half] = /Sunset (\d+):(\d+) (AM|PM)/.exec(text)!;
  return (Number(h) % 12) * 60 + Number(m) + (half === 'PM' ? 720 : 0);
};
const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3));

describe('sunTimes against MET Norway (api.met.no sunrise/3.0, read 2026-12-23)', () => {
  it.each([
    ['Lisbon', '2026-12-28', '07:53', '17:22'],
    ['Lisbon', '2027-06-21', '06:11', '21:04'],
    ['Kyoto', '2026-12-28', '07:03', '16:52'],
    ['Kyoto', '2027-06-21', '04:43', '19:14'],
    ['Auckland', '2026-12-28', '06:01', '20:42'],
    ['Auckland', '2027-06-21', '07:33', '17:11'],
    ['Honolulu', '2026-12-28', '07:07', '17:58'],
    ['Honolulu', '2027-06-21', '05:50', '19:16'],
    ['Reykjavik', '2026-12-28', '11:22', '15:36'],
    ['Reykjavik', '2027-06-21', '02:55', '24:03'],
    ['New York', '2026-12-28', '07:19', '16:36'],
    ['New York', '2027-06-21', '05:25', '20:30'],
    ['Kiritimati', '2026-12-28', '06:30', '18:31'],
    ['Kiritimati', '2027-06-21', '06:24', '18:38'],
  ])('%s on %s: sunrise %s, sunset %s', (city, date, rise, set) => {
    const [lat, lng, zone] = CITIES[city];
    const sun = sunTimes(date, lat, lng, zone);
    expect(Math.abs(minutesInto(date, sun.sunrise as number, zone) - minutes(rise))).toBeLessThanOrEqual(2);
    expect(Math.abs(minutesInto(date, sun.sunset as number, zone) - minutes(set))).toBeLessThanOrEqual(2);
  });
});

describe('eveningLine', () => {
  it('names golden hour and sunset on an ordinary day', () => {
    expect(line('Kyoto', '2026-12-28')).toBe('Golden hour 4:14 PM · Sunset 4:53 PM');
  });
  it('shows a sunset after midnight on the evening it belongs to', () => {
    expect(line('Reykjavik', '2027-06-21')).toBe('Golden hour 10:07 PM · Sunset 12:04 AM');
  });
  it('covers a sun that never climbs, never sets or never rises', () => {
    const polar = (date: string, lat: number, lng: number, zone: string) => eveningLine(date, sunTimes(date, lat, lng, zone), zone);
    expect(line('Reykjavik', '2026-12-28')).toBe('Low golden light all day · Sunset 3:36 PM');
    expect(polar('2027-06-21', 69.6496, 18.956, 'Europe/Oslo')).toBe("Golden hour 10:35 PM · The sun doesn't set");
    expect(polar('2026-12-28', 69.6496, 18.956, 'Europe/Oslo')).toBe("The sun doesn't rise");
    expect(polar('2027-06-21', 89, 0, 'UTC')).toBe("The sun doesn't set");
    expect(polar('2027-03-25', 89.9, 0, 'UTC')).toBe("Low golden light all day · The sun doesn't set");
  });
});

describe('clockLabel', () => {
  it('writes midnight, noon and wrapped times the American way', () => {
    expect([0, 5, 720, 779.6, 1444, -30].map(clockLabel)).toEqual(['12:00 AM', '12:05 AM', '12:00 PM', '1:00 PM', '12:04 AM', '11:30 PM']);
  });
});

describe('the day the clocks change', () => {
  it('reads that evening on the new time', () => {
    const at = (date: string) => minutes24(line('Lisbon', date)!);
    expect(at('2027-03-28') - at('2027-03-27')).toBeGreaterThanOrEqual(60); // an hour on, plus the longer day
    expect(at('2027-03-28') - at('2027-03-27')).toBeLessThanOrEqual(62);
  });
});

describe('goldenHourLine', () => {
  const kyoto = { countryCode: 'JP', lat: 35.0116, lng: 135.7681 };
  it("counts from today on the city's own clock", () => {
    const now = Date.parse('2026-12-27T16:00:00Z'); // 1 AM on December 28 in Kyoto
    expect(goldenHourLine(kyoto, '2026-12-28', now)).toBe('Golden hour 4:14 PM · Sunset 4:53 PM');
    expect(goldenHourLine(kyoto, '2026-12-27', now)).toBeNull();
  });
  it('shows nothing without a date, a position or a zone', () => {
    const now = Date.parse('2026-12-01T00:00:00Z');
    expect(goldenHourLine(kyoto, null, now)).toBeNull();
    expect(goldenHourLine({ countryCode: 'JP', lat: null, lng: null }, '2026-12-28', now)).toBeNull();
    expect(goldenHourLine({ countryCode: null, lat: 200, lng: 500 }, '2026-12-28', now)).toBeNull();
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx jest __tests__/utils/sunTimes.test.ts --watchAll=false`

Expected: FAIL, "Cannot find module '@/utils/sunTimes'".

- [ ] **Step 3: Write the module**

`utils/sunTimes.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to make sure it passes**

Run: `npx jest __tests__/utils/sunTimes.test.ts --watchAll=false`

Expected: 21 passed.

- [ ] **Step 5: Show the line on the trip page and Home**

`components/ui/GoldenHourLine.tsx`:

```tsx
import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SunHorizon } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { goldenHourLine } from '@/utils/sunTimes';
import { FontSize } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';

/** When the evening light is good that day in that city (spec 2026-12-23), or nothing. Worked out on the phone. */
export const GoldenHourLine = memo(function GoldenHourLine({ countryCode, lat, lng, date }: { countryCode: string | null; lat: number | null; lng: number | null; date: string | null }) {
  const { colors } = useTheme();
  const line = useMemo(() => (date ? goldenHourLine({ countryCode, lat, lng }, date, Date.now()) : null), [countryCode, lat, lng, date]);
  if (!line) return null;
  return (
    <View style={styles.row} accessibilityRole="text">
      <SunHorizon size={14} color={colors.accent.amber} weight="duotone" />
      <Text style={[styles.text, { color: colors.text.secondary }]} numberOfLines={2}>{line}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing['1'] + 2, marginTop: Spacing['1'] },
  text: { flex: 1, fontSize: FontSize.sm, lineHeight: 18 },
});
```

`app/trip/[id].tsx`:

```diff
@@ -76,6 +76,7 @@ import { BeforeYouGoSheet } from '@/components/trip/BeforeYouGoSheet';
 import { internationalCountries, showBeforeYouGo, tripCountries } from '@/utils/beforeYouGo';
 import { homeRegion } from '@/utils/homeRegion';
 import { HolidayLine } from '@/components/ui/HolidayLine';
+import { GoldenHourLine } from '@/components/ui/GoldenHourLine';
 import { dayCountry } from '@/utils/holidays';
 import { trainLink, type LegCity } from '@/utils/trainLinks';
 import { linkTemplatesFromEnv } from '@/utils/partnerLinks';
@@ -1273,7 +1274,16 @@ export default function TripDetailScreen() {
                       const c = [trip.destination, ...(trip.additionalDestinations ?? [])][day.destinationIndex ?? 0] ?? trip.destination;
                       return <DayWeatherBadge lat={c.lat} lng={c.lng} date={dayDateFor(tripStartDay, day.dayNumber)} />;
                     })()}
-                    notice={<HolidayLine countryCode={dayCountry(trip, day.destinationIndex)} date={dayDateFor(tripStartDay, day.dayNumber)} />}
+                    notice={(() => {
+                      const c = [trip.destination, ...(trip.additionalDestinations ?? [])][day.destinationIndex ?? 0] ?? trip.destination;
+                      const date = dayDateFor(tripStartDay, day.dayNumber);
+                      return (
+                        <>
+                          <HolidayLine countryCode={dayCountry(trip, day.destinationIndex)} date={date} />
+                          <GoldenHourLine countryCode={c.countryCode ?? null} lat={c.lat} lng={c.lng} date={date} />
+                        </>
+                      );
+                    })()}
                     onReorderActivities={canEditItinerary ? handleReorderActivities : undefined}
                     onDeleteDay={canEditItinerary ? () => (ci !== undefined && routeSaved ? deleteDayInCity(day, ci) : handleDeleteDay(day)) : undefined}
                     resolvingActivityId={resolvingActivityId}
```

`components/home/TodayCard.tsx`:

```diff
@@ -17,6 +17,7 @@ import { FontSize, FontWeight } from '@/constants/typography';
 import { BorderRadius, Spacing } from '@/constants/spacing';
 import { DayWeatherBadge } from '@/components/ui/DayWeatherBadge';
 import { HolidayLine } from '@/components/ui/HolidayLine';
+import { GoldenHourLine } from '@/components/ui/GoldenHourLine';
 import { toCalendarDate } from '@/utils/calendarDate';
 
 export const TodayCard = memo(function TodayCard({ trip, info, booking }: { trip: TripWithDays; info: TodayInfo; booking: DayBooking | null }) {
@@ -41,6 +42,7 @@ export const TodayCard = memo(function TodayCard({ trip, info, booking }: { trip
             <>
               <DayWeatherBadge lat={c.lat} lng={c.lng} date={toCalendarDate(new Date())} />
               <HolidayLine countryCode={c.countryCode ?? null} date={toCalendarDate(new Date())} />
+              <GoldenHourLine countryCode={c.countryCode ?? null} lat={c.lat} lng={c.lng} date={toCalendarDate(new Date())} />
             </>
           );
         })()}
```

- [ ] **Step 6: Check types**

Run: `npx tsc --noEmit`

Expected: no errors.

- [ ] **Step 7: Commit**

```bash
git add utils/sunTimes.ts components/ui/GoldenHourLine.tsx components/home/TodayCard.tsx 'app/trip/[id].tsx' __tests__/utils/sunTimes.test.ts
git commit -m "feat(trips): golden hour and sunset on each trip day and Home’s Today card

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 3: The jet lag rules

**Files:**
- Create: `utils/jetLag.ts`
- Test: `__tests__/utils/jetLag.test.ts`

**Interfaces:**
- Consumes: `sunTimes`, `minutesInto`, `Crossing`, `SunPlace` (Task 2); `cityTimeZone`, `usableZone`, `offsetMinutes` (Task 1); existing `daysBetween`, `tripSpan`, `SpanTrip` (`utils/homeState`), `addDays` (`utils/pastTrip`), `airportZone`, `flightClock` (`utils/airportTime`), `TripBooking` (`utils/bookingDays`).
- Produces:
  - `JET_LAG_FOOTER`, `JetLagRow { label; text }`, `JetLagPlan { title; rows }`
  - `JetLagTrip extends SpanTrip { destination: SunPlace & { name } }`
  - `homeZone({ bookings, start, today, remembered, phone }): { zone; remember }`, where `remember` is a zone to save, or null
  - `jetLagPlan(trip, home, today, isMember): JetLagPlan | null`

- [ ] **Step 1: Write the failing test**

`__tests__/utils/jetLag.test.ts`:

```ts
import { clockDifference, daylightAdvice, homeZone, jetLagPlan, lowPoint, movesEarlier, shiftHours, type JetLagTrip } from '@/utils/jetLag';
import type { TripBooking } from '@/utils/bookingDays';

const KYOTO = { name: 'Kyoto', countryCode: 'JP', lat: 35.01, lng: 135.77 };
const LISBON = { name: 'Lisbon', countryCode: 'PT', lat: 38.72, lng: -9.14 };
const TROMSO = { name: 'Tromsø', countryCode: 'NO', lat: 69.65, lng: 18.96 };
const REYKJAVIK = { name: 'Reykjavik', countryCode: 'IS', lat: 64.15, lng: -21.94 };
const HONOLULU = { name: 'Honolulu', countryCode: 'US', lat: 21.31, lng: -157.86 };
const DELHI = { name: 'Delhi', countryCode: 'IN', lat: 28.61, lng: 77.21 };
const KATHMANDU = { name: 'Kathmandu', countryCode: 'NP', lat: 27.72, lng: 85.32 };
const TODAY = '2026-12-23';

const trip = (destination: JetLagTrip['destination'], startDay = '2026-12-28', end = '2027-01-05'): JetLagTrip =>
  ({ startDay, endDate: { toDate: () => new Date(`${end}T12:00:00`) }, destination }) as JetLagTrip;
const plan = (t: JetLagTrip, home: string | null, today = TODAY, isMember = true) => jetLagPlan(t, home, today, isMember);
const rows = (t: JetLagTrip, home: string, today = TODAY) => plan(t, home, today)!.rows.map((r) => `${r.label}: ${r.text}`);

describe('the shift', () => {
  it('goes the shorter way round the day', () => {
    expect(shiftHours(9)).toBe(9);
    expect(shiftHours(17)).toBe(-7);
    expect(shiftHours(-19)).toBe(5);
    expect(shiftHours(12)).toBe(12);
    expect(shiftHours(-12)).toBe(12);
  });
  it('moves earlier going east, up to nine and a half hours', () => {
    expect([3, 9, 9.5].every(movesEarlier)).toBe(true);
    expect([10, 12, -3, -11].some(movesEarlier)).toBe(false);
  });
  it('follows daylight saving on the date', () => {
    // The US changes on March 14, 2027 and Europe on March 28.
    expect(clockDifference('America/New_York', 'Europe/Lisbon', '2027-03-10')).toBe(5);
    expect(clockDifference('America/New_York', 'Europe/Lisbon', '2027-03-20')).toBe(4);
    expect(clockDifference('America/New_York', 'Europe/Lisbon', '2027-04-02')).toBe(5);
  });
  it('brings the low point back to 4 AM, an hour a day earlier or an hour and a half later', () => {
    expect([0, 1, 2].map((k) => lowPoint(3, k))).toEqual([7, 6, 5]);
    expect([0, 1, 2].map((k) => lowPoint(-3, k))).toEqual([1, 2.5, null]);
  });
});

describe('daylightAdvice, with the sun up from 7 AM to 7 PM', () => {
  const ANYTIME = 'Get outside in daylight whenever you like.';
  const before = (h: string) => `Before that, from ${h}, wear sunglasses or stay in.`;
  it.each([
    [3, ['Get daylight 9 AM – 2 PM.', 'Get daylight 8 AM – 1 PM.', 'Get daylight 7 AM – 12 PM.']],
    [5, [`Get daylight 11 AM – 4 PM. ${before('7 AM')}`, `Get daylight 10 AM – 3 PM. ${before('7 AM')}`, 'Get daylight 9 AM – 2 PM.']],
    [6, [`Get daylight 12 PM – 5 PM. ${before('7 AM')}`, `Get daylight 11 AM – 4 PM. ${before('7 AM')}`, `Get daylight 10 AM – 3 PM. ${before('7 AM')}`]],
    [9, [`Get daylight 3 PM – 7 PM. ${before('10 AM')}`, `Get daylight 2 PM – 7 PM. ${before('9 AM')}`, `Get daylight 1 PM – 6 PM. ${before('8 AM')}`]],
    [9.5, [`Get daylight 3:30 PM – 7 PM. ${before('10:30 AM')}`, `Get daylight 2:30 PM – 7 PM. ${before('9:30 AM')}`, `Get daylight 1:30 PM – 6:30 PM. ${before('8:30 AM')}`]],
    [10.5, ['Get daylight 7 AM – 12:30 PM. From 2:30 PM to 7 PM, wear sunglasses or stay in.', 'Get daylight 7 AM – 2 PM. From 4 PM to 7 PM, wear sunglasses or stay in.', 'Get daylight 8:30 AM – 3:30 PM.']],
    [12, ['Get daylight 7 AM – 2 PM. From 4 PM to 7 PM, wear sunglasses or stay in.', 'Get daylight 8:30 AM – 3:30 PM.', 'Get daylight 10 AM – 5 PM.']],
    [-3, ['Get daylight 4 PM – 7 PM.', 'Get daylight 5:30 PM – 7 PM.', ANYTIME]],
    [-8, ['Get daylight 11 AM – 6 PM.', 'Get daylight 12:30 PM – 7 PM.', 'Get daylight 2 PM – 7 PM.']],
    [-11, ['Get daylight 8 AM – 3 PM.', 'Get daylight 9:30 AM – 4:30 PM.', 'Get daylight 11 AM – 6 PM.']],
  ])('%s hours', (shift, days) => {
    expect([0, 1, 2].map((k) => daylightAdvice(shift, k, [7, 19]))).toEqual(days);
  });
  it('never sends anyone out before 7 AM, however early the sun is up', () => {
    expect(daylightAdvice(3, 2, [4, 22])).toBe('Get daylight 7 AM – 12 PM.');
  });
});

describe('jetLagPlan', () => {
  const ARRIVE = 'The day you arrive: Stay up until about 10 PM. If you nap, keep it under 30 minutes.';
  it('Kyoto from London in December', () => {
    const p = plan(trip(KYOTO), 'Europe/London')!;
    expect(p.title).toBe('Kyoto is 9 hours ahead');
    expect(p.rows.map((r) => `${r.label}: ${r.text}`)).toEqual([
      'Before you leave: For 3 nights, go to bed an hour earlier each night.',
      ARRIVE,
      'First full day: Get daylight 3 PM – 5 PM. Before that, from 10 AM, wear sunglasses or stay in.',
      'Second full day: Get daylight 2 PM – 5 PM. Before that, from 9 AM, wear sunglasses or stay in.',
      'Third full day: Get daylight 1 PM – 5 PM. Before that, from 8 AM, wear sunglasses or stay in.',
    ]);
  });
  it('Kyoto from Los Angeles: 17 hours on the clock, 7 hours later for the body', () => {
    expect(plan(trip(KYOTO), 'America/Los_Angeles')!.title).toBe('Kyoto is 17 hours ahead');
    expect(rows(trip(KYOTO), 'America/Los_Angeles')).toEqual([
      'Before you leave: For 3 nights, go to bed an hour later each night.',
      ARRIVE,
      'First full day: Get daylight 12 PM – 5 PM.',
      'Second full day: Get daylight 1:30 PM – 5 PM.',
      'Third full day: Get daylight 3 PM – 5 PM.',
    ]);
  });
  it('counts the nights left before leaving, and drops the row once the trip starts', () => {
    const first = (today: string) => plan(trip(LISBON), 'America/New_York', today)!.rows[0].text;
    expect(first('2026-12-26')).toBe('For 2 nights, go to bed an hour earlier each night.');
    expect(first('2026-12-27')).toBe('Tonight, go to bed an hour earlier.');
    expect(plan(trip(LISBON), 'America/New_York', '2026-12-28')!.rows[0].label).toBe('The day you arrive');
  });
  it('says half and quarter hours, and behind', () => {
    expect(plan(trip(DELHI), 'America/New_York')!.title).toBe('Delhi is 10½ hours ahead');
    expect(plan(trip(KATHMANDU), 'Europe/London')!.title).toBe('Kathmandu is 5¾ hours ahead');
    expect(plan(trip(HONOLULU), 'America/New_York')!.title).toBe('Honolulu is 5 hours behind');
  });
  it('a three-day trip has two full days', () => {
    expect(plan(trip(LISBON, '2026-12-28', '2026-12-30'), 'America/New_York')!.rows.map((r) => r.label))
      .toEqual(['Before you leave', 'The day you arrive', 'First full day', 'Second full day']);
  });
  it('gives only the hours to avoid when the good ones are dark', () => {
    expect(rows(trip(REYKJAVIK), 'America/Anchorage')[2]).toBe('First full day: From 11:30 AM to 3 PM, wear sunglasses or stay in.');
  });
  it('lists no days when the sun never rises', () => {
    expect(plan(trip(TROMSO), 'Asia/Tokyo')!.rows.map((r) => r.label)).toEqual(['Before you leave', 'The day you arrive']);
  });
  it('stays until the fourth day of the trip', () => {
    expect(plan(trip(KYOTO), 'Europe/London', '2026-12-31')).not.toBeNull();
    expect(plan(trip(KYOTO), 'Europe/London', '2027-01-01')).toBeNull();
  });
  it('shows nothing when there is nothing to say or something is missing', () => {
    expect(plan(trip(KYOTO), 'Asia/Seoul')).toBeNull(); // no difference
    expect(plan(trip(LISBON), 'Europe/Berlin')).toBeNull(); // 1 hour
    expect(plan(trip(KYOTO, '2026-12-28', '2026-12-29'), 'Europe/London')).toBeNull(); // 2 days
    expect(plan(trip(KYOTO), 'Europe/London', TODAY, false)).toBeNull(); // not a member
    expect(plan(trip(KYOTO), null)).toBeNull(); // no home
    expect(plan(trip({ ...KYOTO, lat: null, lng: null }), 'Europe/London')).toBeNull(); // no position
    expect(plan({ destination: KYOTO } as JetLagTrip, 'Europe/London')).toBeNull(); // no dates
  });
  it('a trip that is over shows nothing, even a short one', () => {
    expect(plan(trip(KYOTO, '2026-12-28', '2026-12-30'), 'Europe/London', '2026-12-31')).toBeNull();
  });
});

describe('homeZone', () => {
  const flight = (origin: string, departureTime: string, over: object = {}): TripBooking =>
    ({ kind: 'boarding_pass', item: { id: origin, origin, destination: 'KIX', departureTime, status: 'upcoming', ...over } }) as unknown as TripBooking;
  const base = { start: '2026-12-28', today: TODAY, remembered: null, phone: 'America/Chicago' };
  it('takes the first of your own flights', () => {
    const bookings = [flight('KIX', '2026-12-28T20:00:00Z'), flight('JFK', '2026-12-27T17:00:00Z')];
    expect(homeZone({ ...base, bookings }).zone).toBe('America/New_York');
  });
  it('ignores flights after the first day, cancelled ones, other people and unreadable times', () => {
    const others: TripBooking[] = [
      flight('KIX', '2026-12-30T03:00:00Z'),
      flight('JFK', '2026-12-27T17:00:00Z', { status: 'cancelled' }),
      { ...flight('LHR', '2026-12-27T11:00:00Z'), sharedBy: { uid: 'x', name: 'Alice', tripId: 't' } } as TripBooking,
      flight('SYD', ''),
    ];
    expect(homeZone({ ...base, bookings: others }).zone).toBe('America/Chicago');
  });
  it('remembers the phone’s zone before the trip, and asks to save it only when it changed', () => {
    expect(homeZone({ ...base, bookings: [] })).toEqual({ zone: 'America/Chicago', remember: 'America/Chicago' });
    expect(homeZone({ ...base, bookings: [], today: '2026-12-27' })).toEqual({ zone: 'America/Chicago', remember: 'America/Chicago' });
    expect(homeZone({ ...base, bookings: [], remembered: 'America/Chicago' })).toEqual({ zone: 'America/Chicago', remember: null });
  });
  it('follows the phone until two days before, so a trip opened while abroad on another one is right by the time it matters', () => {
    const abroad = { ...base, bookings: [], remembered: 'Asia/Tokyo' };
    expect(homeZone({ ...abroad, today: '2026-12-26' })).toEqual({ zone: 'America/Chicago', remember: 'America/Chicago' });
    expect(homeZone({ ...abroad, today: '2026-12-26', phone: null })).toEqual({ zone: 'Asia/Tokyo', remember: null });
  });
  it('keeps the remembered zone from the day before, when the phone may already be on the way', () => {
    const layover = { ...base, bookings: [], remembered: 'America/Chicago', phone: 'Europe/London' };
    expect(homeZone({ ...layover, today: '2026-12-27' })).toEqual({ zone: 'America/Chicago', remember: null });
    expect(homeZone({ ...layover, today: '2026-12-28' })).toEqual({ zone: 'America/Chicago', remember: null });
  });
  it('remembers it even when a flight decides, in case the flight goes', () => {
    expect(homeZone({ ...base, bookings: [flight('JFK', '2026-12-27T17:00:00Z')] })).toEqual({ zone: 'America/New_York', remember: 'America/Chicago' });
  });
  it('never takes the phone’s zone once the trip has started', () => {
    expect(homeZone({ ...base, bookings: [], today: '2026-12-28' })).toEqual({ zone: null, remember: null });
  });
  it('an airport we don’t know falls back', () => {
    expect(homeZone({ ...base, bookings: [flight('QQQ', '2026-12-27T17:00:00Z')] }).zone).toBe('America/Chicago');
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx jest __tests__/utils/jetLag.test.ts --watchAll=false`

Expected: FAIL, "Cannot find module '@/utils/jetLag'".

- [ ] **Step 3: Write the module**

`utils/jetLag.ts`:

```ts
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
```

- [ ] **Step 4: Run the test to make sure it passes**

Run: `npx jest __tests__/utils/jetLag.test.ts --watchAll=false && npx tsc --noEmit`

Expected: 33 passed; no type errors.

- [ ] **Step 5: Commit**

```bash
git add utils/jetLag.ts __tests__/utils/jetLag.test.ts
git commit -m "feat(trips): jet lag rules — which way to shift, and when to get daylight

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 4: The jet lag card

**Files:**
- Create: `hooks/useJetLag.ts`, `components/trip/JetLagCard.tsx`
- Modify: `utils/beforeYouGo.ts` (`showBeforeYouGo`), `components/trip/BeforeYouGoSheet.tsx`, `app/trip/[id].tsx`
- Test: `__tests__/utils/beforeYouGo.test.ts`

**Interfaces:**
- Consumes: `homeZone`, `jetLagPlan`, `JetLagPlan`, `JET_LAG_FOOTER` (Task 3).
- Produces: `useJetLag(trip, bookings, today, isMember): JetLagPlan | null`; `JetLagCard({ plan })`; `BeforeYouGoSheet` takes `jetLag: JetLagPlan | null`; the chip's rule takes a fifth argument, `hasJetLag = false`.

- [ ] **Step 1: Write the failing test**

`__tests__/utils/beforeYouGo.test.ts`:

```diff
@@ -83,4 +83,12 @@ describe('showBeforeYouGo', () => {
   it('an undated trip counts as upcoming', () => {
     expect(showBeforeYouGo(trip(['CZ'], { startDay: null }), today, true, 'US')).toBe(true);
   });
+  it('a domestic trip shows it only with a jet lag card (New York to Hawaii)', () => {
+    expect(showBeforeYouGo(trip(['US']), today, true, 'US', false)).toBe(false);
+    expect(showBeforeYouGo(trip(['US']), today, true, 'US', true)).toBe(true);
+  });
+  it('a jet lag card never shows it to a non-member or on a past trip', () => {
+    expect(showBeforeYouGo(trip(['US']), today, false, 'US', true)).toBe(false);
+    expect(showBeforeYouGo(trip(['US'], { startDay: '2026-10-01' }), today, true, 'US', true)).toBe(false);
+  });
 });
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx jest __tests__/utils/beforeYouGo.test.ts --watchAll=false`

Expected: 1 failed ("a domestic trip shows it only with a jet lag card (New York to Hawaii)"), 17 passed.

- [ ] **Step 3: Let the chip show for a jet lag card**

`utils/beforeYouGo.ts`:

```diff
@@ -51,10 +51,10 @@ export function countryRows(code: string, home: string | null): { code: string;
   return { code, name: c.name, rows };
 }
 
-/** Upcoming or current (undated = upcoming), members only, at least one known international country. */
-export function showBeforeYouGo(trip: CountryTrip & SpanTrip, today: string, isMember: boolean, home: string | null): boolean {
+/** Upcoming or current (undated = upcoming), members only, at least one known international country or a jet lag card. */
+export function showBeforeYouGo(trip: CountryTrip & SpanTrip, today: string, isMember: boolean, home: string | null, hasJetLag = false): boolean {
   if (!isMember) return false;
   const { end } = tripSpan(trip);
   if (end && end < today) return false;
-  return internationalCountries(tripCountries(trip), home).some((c) => COUNTRY_INFO[c]);
+  return hasJetLag || internationalCountries(tripCountries(trip), home).some((c) => COUNTRY_INFO[c]);
 }
```

- [ ] **Step 4: Run the test to make sure it passes**

Run: `npx jest __tests__/utils/beforeYouGo.test.ts --watchAll=false`

Expected: 18 passed.

- [ ] **Step 5: The hook and the card**

A failed AsyncStorage read counts as "nothing remembered", so the card still works.

`hooks/useJetLag.ts`:

```ts
import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { homeZone, jetLagPlan, type JetLagPlan, type JetLagTrip } from '@/utils/jetLag';
import { tripSpan } from '@/utils/homeState';
import type { TripBooking } from '@/utils/bookingDays';

const homeKey = (tripId: string) => `jetLagHome:${tripId}`;

/**
 * The jet lag card for a trip, or null (spec 2026-12-23). The home zone is remembered on this phone before the trip
 * starts: the phone changes zone on landing, and without it the card would go exactly when it's needed.
 */
export function useJetLag(trip: (JetLagTrip & { id: string }) | null, bookings: TripBooking[], today: string, isMember: boolean): JetLagPlan | null {
  const tripId = isMember ? trip?.id ?? null : null;
  const [kept, setKept] = useState<{ tripId: string; zone: string | null } | null>(null);
  useEffect(() => {
    if (!tripId) return;
    let live = true;
    AsyncStorage.getItem(homeKey(tripId)).catch(() => null).then((zone) => { if (live) setKept({ tripId, zone }); });
    return () => { live = false; };
  }, [tripId]);

  const start = trip ? tripSpan(trip).start : null;
  const home = useMemo(() => {
    if (!tripId || !start || kept?.tripId !== tripId) return null;
    return homeZone({ bookings, start, today, remembered: kept.zone, phone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null });
  }, [tripId, start, kept, bookings, today]);

  const remember = home?.remember ?? null;
  useEffect(() => {
    if (!tripId || !remember) return;
    setKept({ tripId, zone: remember });
    AsyncStorage.setItem(homeKey(tripId), remember).catch(() => {});
  }, [tripId, remember]);

  return useMemo(() => (trip && home ? jetLagPlan(trip, home.zone, today, isMember) : null), [trip, home, today, isMember]);
}
```

`components/trip/JetLagCard.tsx`:

```tsx
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AirplaneLanding, Moon, Sun } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { JET_LAG_FOOTER, type JetLagPlan } from '@/utils/jetLag';

const icon = (label: string) => (label === 'Before you leave' ? Moon : label === 'The day you arrive' ? AirplaneLanding : Sun);

/** What to do about the time difference (spec 2026-12-23), at the top of Before you go. */
export function JetLagCard({ plan }: { plan: JetLagPlan }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>JET LAG</Text>
      <View style={[styles.card, { backgroundColor: colors.background.card }]}>
        <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">{plan.title}</Text>
        {plan.rows.map((r) => {
          const RowIcon = icon(r.label);
          return (
            <View key={r.label} style={styles.row} accessible accessibilityLabel={`${r.label}. ${r.text}`}>
              <RowIcon size={16} color={colors.text.secondary} weight="duotone" />
              <View style={styles.rowText}>
                <Text style={[styles.label, { color: colors.text.tertiary }]}>{r.label}</Text>
                <Text style={[styles.value, { color: colors.text.primary }]}>{r.text}</Text>
              </View>
            </View>
          );
        })}
      </View>
      <Text style={[styles.footer, { color: colors.text.secondary }]}>{JET_LAG_FOOTER}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  eyebrow: { fontSize: 11, fontWeight: '500', letterSpacing: 0.9 },
  card: { borderRadius: 16, paddingHorizontal: 16, paddingVertical: 4 },
  title: { fontSize: 17, fontWeight: '500', letterSpacing: -0.2, paddingTop: 12, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 8 },
  rowText: { flex: 1 },
  label: { fontSize: 13 },
  value: { fontSize: 15, lineHeight: 21 },
  footer: { fontSize: 12, lineHeight: 17 },
});
```

- [ ] **Step 6: Put the card in the sheet**

`components/trip/BeforeYouGoSheet.tsx`:

```diff
@@ -7,6 +7,8 @@ import { useTheme } from '@/hooks/useTheme';
 import { countryRows, type CountryRow } from '@/utils/beforeYouGo';
 import { airaloUrl } from '@/utils/esim';
 import { linkTemplatesFromEnv } from '@/utils/partnerLinks';
+import { JetLagCard } from '@/components/trip/JetLagCard';
+import type { JetLagPlan } from '@/utils/jetLag';
 
 const TEMPLATES = linkTemplatesFromEnv(process.env);
 const ROW_ICONS: Record<CountryRow['kind'], Icon> = { plugs: Plug, money: Money, tipping: HandCoins, emergency: Phone, driving: Car, water: Drop };
@@ -14,9 +16,9 @@ const ROW_ICONS: Record<CountryRow['kind'], Icon> = { plugs: Plug, money: Money,
 /**
  * Before you go (spec docs/superpowers/specs/2026-11-12-trip-extras-design.md): one section per international country
  * on the trip — plugs vs home, money, tipping, emergency (tap to call), driving, tap water — and an Airalo eSIM link.
- * Built-in data, so it works offline.
+ * Built-in data, so it works offline. A jet lag card comes first when the time difference calls for one (spec 2026-12-23).
  */
-export function BeforeYouGoSheet({ visible, countries, home, onClose }: { visible: boolean; countries: string[]; home: string | null; onClose: () => void }) {
+export function BeforeYouGoSheet({ visible, countries, home, jetLag, onClose }: { visible: boolean; countries: string[]; home: string | null; jetLag: JetLagPlan | null; onClose: () => void }) {
   const { colors } = useTheme();
   const insets = useSafeAreaInsets();
   const sections = useMemo(() => countries.map((code) => ({ ...countryRows(code, home), esim: airaloUrl(code, TEMPLATES) })), [countries, home]);
@@ -40,6 +42,7 @@ export function BeforeYouGoSheet({ visible, countries, home, onClose }: { visibl
         </View>
 
         <ScrollView contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}>
+          {jetLag ? <JetLagCard plan={jetLag} /> : null}
           {sections.map((s) => (
             <View key={s.code} style={styles.country}>
               <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>{s.name.toUpperCase()}</Text>
```

`app/trip/[id].tsx`:

```diff
@@ -77,6 +77,7 @@ import { internationalCountries, showBeforeYouGo, tripCountries } from '@/utils/
 import { homeRegion } from '@/utils/homeRegion';
 import { HolidayLine } from '@/components/ui/HolidayLine';
 import { GoldenHourLine } from '@/components/ui/GoldenHourLine';
+import { useJetLag } from '@/hooks/useJetLag';
 import { dayCountry } from '@/utils/holidays';
 import { trainLink, type LegCity } from '@/utils/trainLinks';
 import { linkTemplatesFromEnv } from '@/utils/partnerLinks';
@@ -449,7 +450,8 @@ export default function TripDetailScreen() {
   // opens the trip with ?beforeYouGo=1.
   const bygHome = useMemo(() => homeRegion(Intl.DateTimeFormat().resolvedOptions().locale), []);
   const bygCountries = useMemo(() => (trip ? internationalCountries(tripCountries(trip), bygHome) : []), [trip, bygHome]);
-  const showByg = !!trip && showBeforeYouGo(trip as never, tourToday, canEditItinerary, bygHome);
+  const jetLag = useJetLag(trip ?? null, tripBookings, tourToday, canEditItinerary);
+  const showByg = !!trip && showBeforeYouGo(trip as never, tourToday, canEditItinerary, bygHome, jetLag !== null);
   const [bygVisible, setBygVisible] = useState(false);
   // From Home's eSIM line (?beforeYouGo=1): open once the screen has finished animating in — a Modal presented while
   // this modal is still presenting can fail silently on iOS (final review I4).
@@ -1667,7 +1669,7 @@ export default function TripDetailScreen() {
             onPress={openByg}
             style={[styles.chip, { backgroundColor: colors.background.sunken }]}
             hitSlop={{ top: 8, bottom: 8, left: 4, right: 4 }}
-            accessibilityLabel="Before you go: plugs, money, tipping and emergency numbers"
+            accessibilityLabel={jetLag ? (bygCountries.length > 0 ? 'Before you go: jet lag, plugs, money, tipping and emergency numbers' : 'Before you go: jet lag') : 'Before you go: plugs, money, tipping and emergency numbers'}
           >
             <GlobeHemisphereWest size={13} color={colors.text.secondary} weight="duotone" />
             <Text style={[styles.chipText, { color: colors.text.primary }]}>Before you go</Text>
@@ -1962,7 +1964,7 @@ export default function TripDetailScreen() {
       <BookedSomethingSheet target={bookedTarget} tripId={trip.id} days={sortedDays} startDay={tripStartDay} onClose={() => setBookedTarget(null)} />
       {canEditItinerary && <AgentSheet visible={agentOpen} trip={trip} onClose={() => setAgentOpen(false)} />}
       <CalendarSheet visible={calendarVisible} onClose={() => setCalendarVisible(false)} />
-      <BeforeYouGoSheet visible={bygVisible && showByg} countries={bygCountries} home={bygHome} onClose={closeByg} />
+      <BeforeYouGoSheet visible={bygVisible && showByg} countries={bygCountries} home={bygHome} jetLag={jetLag} onClose={closeByg} />
       <TripMembersSheet
         visible={membersOpen}
         onClose={() => setMembersOpen(false)}
```

- [ ] **Step 7: Check types**

Run: `npx tsc --noEmit`

Expected: no errors.

- [ ] **Step 8: Commit**

```bash
git add utils/beforeYouGo.ts hooks/useJetLag.ts components/trip/JetLagCard.tsx components/trip/BeforeYouGoSheet.tsx 'app/trip/[id].tsx' __tests__/utils/beforeYouGo.test.ts
git commit -m "feat(trips): jet lag card in Before you go

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 5: Look at it, and write it down

**Files:**
- Modify: `CLAUDE.md` (a bullet after "**Trip extras**")

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: nothing new.

- [ ] **Step 1: Run everything**

Run: `npx jest --watchAll=false && npx tsc --noEmit && npm run lint`

Expected: every suite passes, no type errors, 0 lint errors (132 warnings before this work; no new ones).

- [ ] **Step 2: Look at it on a simulator, in dark and light**

An existing EAS development build runs it, since nothing here is native: build `b5e5e1f6-2669-4238-ad01-6a44bf4f1b07` (1.2.3, expires 2027-03-23). No new build is needed. Install it on **one** simulator, and start Metro with `npx expo start --dev-client`. If the app isn't signed in, the owner signs in.

Check, on a small phone (iPhone SE) and a large one:
- a Kyoto trip in the next weeks: every coming day has the golden hour line under the weather and holiday lines; past days don't;
- Home's Today card on a trip that is under way;
- Before you go on that trip: the jet lag card is first, every row readable, the footer not clipped;
- a New York to Honolulu trip: the chip shows, and the sheet has only the jet lag card;
- a 2-day trip: no card.

The simulator runs the app's own JavaScript engine (Hermes), so this also proves `tz-lookup` and the zone-name check work there. Shut down the simulator, Metro and idb afterwards.

- [ ] **Step 3: Run the supernova-design checklist**

Report every line of the pre-ship checklist in `.claude/skills/supernova-design/SKILL.md`, saying which lines don't apply. Fix what fails.

- [ ] **Step 4: Add to CLAUDE.md, right after the "**Trip extras**" bullet**

```markdown
- **Golden hour and jet lag** (spec `docs/superpowers/specs/2026-12-23-golden-hour-jet-lag-design.md`; free, all on the phone, nothing sent) — `utils/cityTimeZone.ts` finds a city's zone (China → Beijing time; one-zone countries from the generated `data/countryZones.ts`, `scripts/build-country-zones.mjs`; else `@photostructure/tz-lookup` when its offsets match the country, else the nearest reference city). `utils/sunTimes.ts` (NOAA formulas; within a minute of MET Norway) gives `goldenHourLine` — evening only, sun 6° up to sunset, on the city's clock, today and later — drawn by `components/ui/GoldenHourLine` in the trip day's `notice` and on Home's Today card. `utils/jetLag.ts` → `hooks/useJetLag` → `components/trip/JetLagCard`, first in Before you go: members, trip ≥ 3 days, ≥ 3 h difference, until the fourth day; east beyond 9.5 h moves **later**. Home zone = your own first flight's origin, else the phone's zone until two days before, remembered in `jetLagHome:{tripId}` (the phone changes zone on landing). The chip shows for an international country **or** a jet lag card. Never mention medication or melatonin
```

- [ ] **Step 5: Commit**

```bash
git add CLAUDE.md
git commit -m "docs: golden hour and jet lag in CLAUDE.md

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

## Self-review notes

- **Spec coverage:**

  | Spec item | Task |
  |---|---|
  | A city's time zone | 1 |
  | Golden hour rules and the five wordings | 2 |
  | The line on the trip page and Home | 2 |
  | When the card shows; home zone; direction; daylight windows; copy | 3 |
  | Remembering home on the phone | 3 (rule), 4 (storage) |
  | The card; the chip for a domestic trip | 4 |
  | Privacy: nothing sent, no policy change | no work needed |
- **Ruling (plan-level): the code here was built and tested in a scratch copy first,** task by task, with each test seen failing before its code and passing after. It hasn't been seen on a phone; Task 5 does that.
- **Ruling (plan-level): the new dependency is pinned exactly** (`11.8.0`).
  - Why: the measured error rate (126 of 34,306 cities) is for this version's data.
  - Cost if wrong: a zone change in the world needs a manual version bump.
- **Ruling (plan-level): What's New and the review notes are updated once, in `2026-12-23-reserve-a-table.md`,** after all three features are in.
