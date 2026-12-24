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
