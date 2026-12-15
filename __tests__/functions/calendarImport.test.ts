import { validCalendarRequest, calendarQuota, calendarEventsText, calendarPrompt, CALENDAR_DAILY_RUNS, MAX_CALENDAR_BOOKINGS } from '../../functions/src/calendarImport';
import { planImport, type Saved } from '../../functions/src/bookingMerge';
import { bookingsFromParse } from '../../functions/src/emailImport';
import { AI_CONSENT_MIN, AI_CONSENT_VERSION } from '../../functions/src/aiConsent';

const event = (over: Record<string, unknown> = {}) => ({ id: 'e1', title: 'Train to Vienna', start: '2027-02-22T09:00:00.000Z', end: '2027-02-22T11:00:00.000Z', allDay: false, location: null, notes: null, ...over });

describe('validCalendarRequest', () => {
  it('accepts a run id and up to 60 events with the whitelisted fields only', () => {
    const r = validCalendarRequest({ runId: 'r123456789', events: [event({ extra: 'dropped' })] });
    expect(r!.events[0]).toEqual(event());
  });
  it('refuses junk, empty and oversized requests', () => {
    expect(validCalendarRequest(null)).toBeNull();
    expect(validCalendarRequest({ runId: 'r1', events: [] })).toBeNull();
    expect(validCalendarRequest({ runId: 'r123456789', events: Array.from({ length: 61 }, () => event()) })).toBeNull();
    expect(validCalendarRequest({ runId: 'r123456789', events: [{ id: 'x' }] })).toBeNull();
  });
});

describe('calendarQuota', () => {
  it('three runs a day', () => {
    expect(calendarQuota(undefined)).toEqual({ ok: true, next: 1 });
    expect(calendarQuota({ count: CALENDAR_DAILY_RUNS - 1 })).toEqual({ ok: true, next: CALENDAR_DAILY_RUNS });
    expect(calendarQuota({ count: CALENDAR_DAILY_RUNS }).ok).toBe(false);
  });
});

describe('prompt', () => {
  it('lists the events and asks for bookings only', () => {
    expect(calendarEventsText([event()])).toContain('Train to Vienna');
    const p = calendarPrompt('BASE');
    expect(p).toContain('BASE');
    expect(p).toContain('calendar events');
    expect(p).toContain(String(MAX_CALENDAR_BOOKINGS));
  });
});

describe('calendar import only fills (trust rule 6)', () => {
  it('a calendar booking never changes or cancels a saved one', () => {
    const wallet: Saved[] = [{ id: 'r1', collection: 'reservations', data: { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2027-02-22', confirmationCode: 'RJ8821', departureLocalTime: '09:19' } }];
    const plan = planImport([{ collection: 'reservations', data: { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2027-02-22', confirmationCode: 'RJ8821', departureLocalTime: '10:00', seat: '4B' }, emailKind: 'confirmation' }], wallet, { sentAtMs: 2, nowMs: 3, source: 'calendar' });
    expect(plan.updates[0].result.changed).toEqual([]);
    expect(plan.updates[0].result.filled.map((f) => f.field)).toEqual(['seat']);
    const cancel = planImport([{ collection: 'reservations', data: { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2027-02-22', confirmationCode: 'RJ8821' }, emailKind: 'cancellation' }], wallet, { sentAtMs: 2, nowMs: 3, source: 'calendar' });
    expect(cancel.updates[0].result.cancelled).toBe(false);
    expect(cancel.updates[0].result.update.cancelledByImport).toBeUndefined();
  });
  it('a new calendar booking is never saved as cancelled', () => {
    const plan = planImport([{ collection: 'reservations', data: { type: 'hotel', title: 'Sacher', checkIn: '2027-02-22' }, emailKind: 'cancellation' }], [], { sentAtMs: 2, nowMs: 3, source: 'calendar' });
    expect(plan.creates[0].data.cancelledByImport).toBeUndefined();
  });
});

describe('maxBookings', () => {
  it('the calendar keeps up to 30 bookings from one answer (email stays at 6)', () => {
    const many = Array.from({ length: 12 }, (_, i) => ({ kind: 'reservation', reservationType: 'restaurant', fields: { title: `R${i}`, confirmationCode: `C${i}xx` } }));
    const ctx = { uid: 'u', emailImportId: 'cal_1', nowIso: 'x' };
    expect(bookingsFromParse({ bookings: many }, ctx)).toHaveLength(6);
    expect(bookingsFromParse({ bookings: many }, ctx, MAX_CALENDAR_BOOKINGS)).toHaveLength(12);
  });
});

describe('consent', () => {
  it('calendar needs version 5; older features keep their minimums', () => {
    expect(AI_CONSENT_VERSION).toBe(5);
    expect(AI_CONSENT_MIN.calendar).toBe(5);
    expect(AI_CONSENT_MIN.trip).toBe(1);
    expect(AI_CONSENT_MIN.screenshots).toBe(4);
  });
});
