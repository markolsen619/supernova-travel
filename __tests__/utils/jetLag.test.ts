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
