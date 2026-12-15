import { isOurCalendar, looksLikeTravel, sentKey, pickTravelEvents, findSummary, MAX_EVENTS, type CalEvent } from '@/utils/calendarBookings';

const NOW = Date.UTC(2026, 11, 14);
const ev = (id: string, title: string, over: Partial<CalEvent> = {}): CalEvent => ({
  id, calendarId: 'home', title, startDate: '2027-02-22T09:00:00.000Z', endDate: '2027-02-22T11:00:00.000Z', allDay: false, ...over,
});
const cals = [{ id: 'home', title: 'Home' }, { id: 'sn', title: 'Supernova trips' }];

describe('isOurCalendar', () => {
  it('is Supernova\'s own subscribed calendar', () => {
    expect(isOurCalendar({ id: 'sn', title: 'Supernova trips' })).toBe(true);
    expect(isOurCalendar({ id: 'x', title: 'Home' })).toBe(false);
  });
});

describe('looksLikeTravel', () => {
  it('Gmail and Apple Mail travel titles', () => {
    for (const t of ['Flight to Amsterdam', 'Train to Vienna', 'Stay at Habyt Vienna', 'Reservation at Lokál', 'Ride reservation', 'Car rental at Hertz', 'Check-in: Hotel Sacher', 'KL 1357 AMS → PRG']) {
      expect(looksLikeTravel(ev('1', t))).toBe(true);
    }
  });
  it('an airport or station location counts', () => {
    expect(looksLikeTravel(ev('1', 'Pick up Kelly', { location: 'Václav Havel Airport Prague (PRG)' }))).toBe(true);
    expect(looksLikeTravel(ev('1', 'Meet', { location: 'Wien Hauptbahnhof' }))).toBe(true);
  });
  it('ordinary events do not', () => {
    for (const t of ['Dentist', 'Veterans Day', 'Black Friday', 'Team standup', 'Thanksgiving']) expect(looksLikeTravel(ev('1', t))).toBe(false);
  });
});

describe('pickTravelEvents', () => {
  it('skips Supernova\'s calendar and our events', () => {
    const out = pickTravelEvents([
      ev('a', 'Train to Vienna', { calendarId: 'sn' }),
      ev('b', 'RegioJet: Prague → Budapest (RJ 1033)', { notes: 'https://supernova-a2125.web.app/trip/x' }),
      ev('c', 'Train to Vienna'),
    ], cals, NOW, new Set());
    expect(out.send.map((e) => e.id)).toEqual(['c']);
  });
  it('only upcoming events, within 12 months', () => {
    const out = pickTravelEvents([
      ev('past', 'Flight to Amsterdam', { startDate: '2026-11-17T09:00:00.000Z', endDate: '2026-11-17T11:00:00.000Z' }),
      ev('far', 'Flight to Tokyo', { startDate: '2028-03-01T09:00:00.000Z', endDate: '2028-03-01T20:00:00.000Z' }),
      ev('ok', 'Flight to Mexico City'),
    ], cals, NOW, new Set());
    expect(out.send.map((e) => e.id)).toEqual(['ok']);
  });
  it('already sent events are not sent again; edited since → sent', () => {
    const e = ev('a', 'Train to Vienna', { lastModifiedDate: '2026-12-01T00:00:00.000Z' });
    expect(pickTravelEvents([e], cals, NOW, new Set([sentKey(e)])).send).toEqual([]);
    const edited = { ...e, lastModifiedDate: '2026-12-10T00:00:00.000Z' };
    expect(pickTravelEvents([edited], cals, NOW, new Set([sentKey(e)])).send).toHaveLength(1);
  });
  it('sends only the whitelisted fields, notes trimmed, and at most 60', () => {
    const many = Array.from({ length: 80 }, (_, i) => ev(`e${i}`, 'Train to Vienna', { notes: 'x'.repeat(3000) }));
    const out = pickTravelEvents(many, cals, NOW, new Set());
    expect(out.send).toHaveLength(MAX_EVENTS);
    expect(out.travelCount).toBe(80);
    expect(Object.keys(out.send[0]).sort()).toEqual(['allDay', 'end', 'id', 'location', 'notes', 'start', 'title']);
    expect(out.send[0].notes!.length).toBe(2000);
    expect(out.keys).toHaveLength(MAX_EVENTS);
  });
});

describe('findSummary', () => {
  it('reads like the result', () => {
    expect(findSummary({ added: 7, updated: 1, unchanged: 2 })).toBe('Added 7 bookings · 3 were already in your wallet');
    expect(findSummary({ added: 1, updated: 0, unchanged: 0 })).toBe('Added 1 booking');
    expect(findSummary({ added: 0, updated: 0, unchanged: 4 })).toBe('Your wallet already has everything in your calendar');
    expect(findSummary({ added: 0, updated: 0, unchanged: 0 })).toBe('No travel bookings found in your calendar yet');
  });
});
