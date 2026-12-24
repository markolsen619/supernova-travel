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
