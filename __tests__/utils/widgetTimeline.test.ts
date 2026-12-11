import { widgetView, widgetTimeline, widgetFlightPass, entryAt, widgetPhotoUrl, type WidgetInput } from '@/utils/widgetTimeline';

// Local wall-clock times (the widget runs on the phone's clock). Setting process.env.TZ inside a Jest test file has no
// effect, so build local instants instead: '2026-11-20T08:00:00Z' here means 08:00 on the machine's clock.
const at = (iso: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(iso)!; return new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]).getTime(); };
const trip = {
  id: 't1', title: 'Prague, Budapest & more', start: '2026-11-18', end: '2026-12-05', coverKey: 'cover-t1',
  days: [
    { date: '2026-11-20', city: 'Prague', weather: '9° cloudy', stops: [
      { title: 'Prague Castle', time: '10:00', visited: false }, { title: 'Lunch at Lokál', time: null, visited: false }, { title: 'Charles Bridge', time: '18:00', visited: false }] },
    { date: '2026-11-21', city: 'Prague', weather: null, stops: [{ title: 'Train to Budapest', time: '09:19', visited: false }] },
  ],
};
const base: WidgetInput = { trip, flight: null, wishCity: null };

describe('widgetView', () => {
  it('before a trip: countdown', () => {
    const v = widgetView(base, at('2026-11-12T12:00:00Z'));
    expect(v).toMatchObject({ kind: 'countdown', eyebrow: '6 DAYS', title: 'Prague, Budapest & more', url: 'supernova://trip/t1', imageKey: 'cover-t1' });
  });
  it('during a trip: next stop by time; untimed stops follow the last passed timed one', () => {
    expect(widgetView(base, at('2026-11-20T08:00:00Z'))).toMatchObject({ kind: 'trip', eyebrow: 'DAY 3 · PRAGUE', title: 'Prague Castle', detail: '10:00', second: 'Then Lunch at Lokál' });
    expect(widgetView(base, at('2026-11-20T11:00:00Z'))).toMatchObject({ title: 'Lunch at Lokál', detail: null, second: 'Then Charles Bridge' });
  });
  it("today's stops done: the trip's photo and title, with tomorrow's first stop (owner, 2026-12-10)", () => {
    expect(widgetView(base, at('2026-11-20T19:00:00Z'))).toMatchObject({
      kind: 'trip', eyebrow: 'DAY 3 · PRAGUE', title: 'Prague, Budapest & more', detail: 'Tomorrow: Train to Budapest · 09:19', imageKey: 'cover-t1',
    });
  });
  it('a trip day with nothing planned, and nothing tomorrow: the photo and title only', () => {
    const quiet: WidgetInput = { ...base, trip: { ...trip, days: [{ date: '2026-11-20', city: 'Prague', weather: null, stops: [] }] } };
    expect(widgetView(quiet, at('2026-11-20T12:00:00Z'))).toMatchObject({ kind: 'trip', title: 'Prague, Budapest & more', detail: null, imageKey: 'cover-t1' });
  });
  it('a trip day with a stop still ahead keeps the stop (no photo)', () => {
    expect(widgetView(base, at('2026-11-20T08:00:00Z')).imageKey).toBeNull();
  });
  it('flight within 6 h wins, until an hour after departure (review focus 4)', () => {
    const flight = { id: 'p1', flightNumber: 'KL1357', route: 'AMS → PRG', departMs: at('2026-11-20T15:10:00Z'), departLocal: '16:10', gate: 'D8', status: null };
    expect(widgetView({ ...base, flight }, at('2026-11-20T09:00:00Z')).kind).toBe('trip'); // 6 h 10 min before: not yet
    expect(widgetView({ ...base, flight }, at('2026-11-20T09:10:00Z')).kind).toBe('flight'); // exactly 6 h before
    expect(widgetView({ ...base, flight }, at('2026-11-20T10:00:00Z'))).toMatchObject({ kind: 'flight', title: 'KL1357', detail: 'Departs 16:10 · Gate D8', url: 'supernova://boarding-pass/p1' });
    expect(widgetView({ ...base, flight }, at('2026-11-20T16:30:00Z')).kind).toBe('trip');
  });
  it('nothing planned: invite to plan, with the top saved city', () => {
    expect(widgetView({ trip: null, flight: null, wishCity: 'Lisbon' }, at('2026-11-12T12:00:00Z'))).toMatchObject({ kind: 'empty', title: 'Plan your next trip', detail: 'Lisbon is on your wish list', url: 'supernova://create' });
  });
});

describe('widgetTimeline', () => {
  it('starts now, changes as stops pass and at midnight (review focus 3)', () => {
    const entries = widgetTimeline(base, at('2026-11-20T08:00:00Z'));
    expect(entries[0].at).toBe(at('2026-11-20T08:00:00Z'));
    expect(entries.map((e) => e.at)).toEqual(expect.arrayContaining([at('2026-11-20T10:01:00Z'), at('2026-11-21T00:00:00Z')]));
    expect(entries.every((e, i) => i === 0 || e.at > entries[i - 1].at)).toBe(true);
    expect(entries[entries.length - 1].at).toBeLessThanOrEqual(at('2026-12-04T08:00:00Z'));
  });
  it('merges consecutive identical views', () => {
    const entries = widgetTimeline({ trip: null, flight: null, wishCity: null }, at('2026-11-12T12:00:00Z'));
    expect(entries).toHaveLength(1);
  });
});

describe('widgetFlightPass', () => {
  const now = at('2026-11-20T08:00:00Z');
  const p = (id: string, iso: string, status = 'upcoming', delayMinutes = 0) => ({ id, departureTime: new Date(at(iso)).toISOString(), status, delayMinutes });
  it('the soonest flight still ahead (or just departed) within 48 h', () => {
    expect(widgetFlightPass([p('b', '2026-11-21T09:00:00Z'), p('a', '2026-11-20T15:00:00Z')], now)?.id).toBe('a');
  });
  it('skips cancelled and completed flights, and ones more than 48 h out or over an hour gone', () => {
    expect(widgetFlightPass([p('a', '2026-11-20T15:00:00Z', 'cancelled'), p('c', '2026-11-20T10:00:00Z', 'completed')], now)).toBeNull();
    expect(widgetFlightPass([p('far', '2026-11-23T09:00:00Z')], now)).toBeNull();
    expect(widgetFlightPass([p('gone', '2026-11-20T06:30:00Z')], now)).toBeNull();
  });
  it('a delay moves the departure', () => {
    expect(widgetFlightPass([p('late', '2026-11-20T06:30:00Z', 'upcoming', 120)], now)?.id).toBe('late');
  });
});

describe('entryAt', () => {
  const v = (title: string) => ({ kind: 'trip' as const, eyebrow: '', title, detail: null, second: null, url: '', imageKey: null });
  const entries = [{ at: 100, view: v('a') }, { at: 200, view: v('b') }, { at: 300, view: v('c') }];
  it('the last entry that has started', () => {
    expect(entryAt(entries, 250)?.title).toBe('b');
    expect(entryAt(entries, 300)?.title).toBe('c');
  });
  it('before the first: the first; none saved: null', () => {
    expect(entryAt(entries, 50)?.title).toBe('a');
    expect(entryAt([], 50)).toBeNull();
  });
});

describe('final review fixes', () => {
  it('I4: the countdown keeps counting for two weeks without the app being opened', () => {
    const entries = widgetTimeline(base, at('2026-11-12T12:00:00Z'));
    expect(entryAt(entries, at('2026-11-15T09:00:00Z'))?.eyebrow).toBe('3 DAYS');
    expect(entryAt(entries, at('2026-11-17T09:00:00Z'))?.eyebrow).toBe('TOMORROW');
    expect(entryAt(entries, at('2026-11-19T09:00:00Z'))?.eyebrow).toMatch(/^DAY 2/);
  });
  it('M1: a stop ticked off is never "next"', () => {
    const ticked = { ...base, trip: { ...trip, days: [{ ...trip.days[0], stops: [{ title: 'Prague Castle', time: '10:00', visited: true }, { title: 'Lunch at Lokál', time: null, visited: false }] }, trip.days[1]] } };
    expect(widgetView(ticked, at('2026-11-20T08:00:00Z')).title).toBe('Lunch at Lokál');
  });
  it("M3: tomorrow's flight says tomorrow", () => {
    const flight = { id: 'p1', flightNumber: 'KL1', route: 'AMS → PRG', departMs: at('2026-11-21T01:00:00Z'), departLocal: '01:00', gate: null, status: null };
    expect(widgetView({ ...base, flight }, at('2026-11-20T20:00:00Z')).eyebrow).toBe('FLIGHT TOMORROW · AMS → PRG');
    expect(widgetView({ ...base, flight }, at('2026-11-21T00:30:00Z')).eyebrow).toBe('FLIGHT TODAY · AMS → PRG');
  });
});

describe('widgetPhotoUrl (Android draws the cover from its URL)', () => {
  const view = { kind: 'countdown' as const, eyebrow: '6 DAYS', title: 'T', detail: null, second: null, url: 'supernova://trip/t1', imageKey: 'cover-t1' };
  it('a photo layout with a key-less https cover', () => {
    expect(widgetPhotoUrl(view, 'https://lh3.googleusercontent.com/p/abc')).toBe('https://lh3.googleusercontent.com/p/abc');
  });
  it('no photo for a layout without one, no cover, or a keyed Places URL (never draw a billed URL)', () => {
    expect(widgetPhotoUrl({ ...view, imageKey: null }, 'https://x.test/a.jpg')).toBeNull();
    expect(widgetPhotoUrl(view, null)).toBeNull();
    expect(widgetPhotoUrl(view, 'https://places.googleapis.com/v1/places/x/photos/y/media?key=AIza123')).toBeNull();
    expect(widgetPhotoUrl(view, 'http://insecure.test/a.jpg')).toBeNull();
  });
});
