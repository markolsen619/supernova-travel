// __tests__/functions/bookingMerge.test.ts
import { normCode, kindKey, matchBooking, type Saved } from '../../functions/src/bookingMerge';

const res = (id: string, d: Record<string, unknown>): Saved => ({ id, collection: 'reservations', data: d });
const pass = (id: string, d: Record<string, unknown>): Saved => ({ id, collection: 'boarding_passes', data: d });
const train = (extra: Record<string, unknown> = {}) => ({ type: 'activity', transitMode: 'train', title: 'RegioJet Prague → Budapest', checkIn: '2026-11-21', confirmationCode: 'RJ-88 21', fromPlace: 'Praha hl.n.', ...extra });

describe('normCode', () => {
  it('ignores case, spaces and dashes; too short is no code', () => {
    expect(normCode(' rj-88 21 ')).toBe('RJ8821');
    expect(normCode('AB')).toBeNull();
    expect(normCode(undefined)).toBeNull();
  });
});

describe('kindKey', () => {
  it('hotel and airbnb are one kind (stays); trains are transit; flights are flights', () => {
    expect(kindKey('reservations', { type: 'hotel' })).toBe('stay');
    expect(kindKey('reservations', { type: 'airbnb' })).toBe('stay');
    expect(kindKey('reservations', { type: 'activity', transitMode: 'train' })).toBe('transit');
    expect(kindKey('reservations', { type: 'restaurant' })).toBe('restaurant');
    expect(kindKey('boarding_passes', {})).toBe('flight');
  });
});

describe('matchBooking', () => {
  it('sure: same kind, same code, same day', () => {
    const wallet = [res('r1', train())];
    expect(matchBooking({ collection: 'reservations', data: train({ confirmationCode: 'rj8821' }) }, wallet, new Set())).toEqual({ kind: 'sure', id: 'r1' });
  });
  it('same code, different day is a different booking (one order code for outbound and return)', () => {
    const wallet = [res('r1', train())];
    expect(matchBooking({ collection: 'reservations', data: train({ checkIn: '2026-11-24' }) }, wallet, new Set()).kind).toBe('new');
  });
  it('stays: same code with overlapping dates is sure', () => {
    const wallet = [res('h1', { type: 'hotel', title: 'Hotel Sacher', checkIn: '2026-11-24', checkOut: '2026-11-26', confirmationCode: '4471-2290' })];
    const incoming = { type: 'airbnb', title: 'Sacher Wien', checkIn: '2026-11-24', checkOut: '2026-11-27', confirmationCode: '44712290' };
    expect(matchBooking({ collection: 'reservations', data: incoming }, wallet, new Set())).toEqual({ kind: 'sure', id: 'h1' });
  });
  it('different codes are never the same booking', () => {
    const wallet = [res('r1', train())];
    expect(matchBooking({ collection: 'reservations', data: train({ confirmationCode: 'ZZ9999' }) }, wallet, new Set()).kind).toBe('new');
  });
  it('probably: same kind, same day, a shared name word, and no code on one side', () => {
    const wallet = [res('h1', { type: 'hotel', title: 'Parliament Hotel Budapest', checkIn: '2026-11-21', confirmationCode: '' })];
    const incoming = { type: 'hotel', title: 'Parliament Boutique', checkIn: '2026-11-21', confirmationCode: 'BK123456' };
    expect(matchBooking({ collection: 'reservations', data: incoming }, wallet, new Set())).toEqual({ kind: 'probably', id: 'h1' });
  });
  it('probably needs a shared name word or the same city', () => {
    const wallet = [res('h1', { type: 'hotel', title: 'Hotel Sacher', checkIn: '2026-11-21', placeCity: 'Vienna' })];
    expect(matchBooking({ collection: 'reservations', data: { type: 'hotel', title: 'Moods Charles Bridge', checkIn: '2026-11-21', placeCity: 'Prague' } }, wallet, new Set()).kind).toBe('new');
    expect(matchBooking({ collection: 'reservations', data: { type: 'hotel', title: 'Different Name', checkIn: '2026-11-21', placeCity: 'Wien' } }, wallet, new Set()).kind).toBe('probably');
  });
  it('kinds are kept apart', () => {
    const wallet = [res('x', { type: 'restaurant', title: 'Lokál', checkIn: '2026-11-21', confirmationCode: 'ABC123' })];
    expect(matchBooking({ collection: 'reservations', data: train({ confirmationCode: 'ABC123' }) }, wallet, new Set()).kind).toBe('new');
  });
  it('flights: same flight number within 18 h', () => {
    const wallet = [pass('p1', { flightNumber: 'KL 1357', departureTime: '2026-11-17T15:10:00Z' })];
    expect(matchBooking({ collection: 'boarding_passes', data: { flightNumber: 'kl1357', departureTime: '2026-11-17T20:00:00Z' } }, wallet, new Set())).toEqual({ kind: 'sure', id: 'p1' });
    expect(matchBooking({ collection: 'boarding_passes', data: { flightNumber: 'KL1357', departureTime: '2026-11-19T15:10:00Z' } }, wallet, new Set()).kind).toBe('new');
  });
  it('each saved booking is matched once (two legs in one email)', () => {
    const wallet = [res('r1', train())];
    const used = new Set<string>();
    expect(matchBooking({ collection: 'reservations', data: train() }, wallet, used)).toEqual({ kind: 'sure', id: 'r1' });
    used.add('r1');
    expect(matchBooking({ collection: 'reservations', data: train() }, wallet, used).kind).toBe('new');
  });
});

import { mergeWrite, HISTORY_KEEP } from '../../functions/src/bookingMerge';

describe('mergeWrite (the trust rules)', () => {
  const o = { source: 'email' as const, emailKind: 'reminder' as const, sentAtMs: 2000, nowMs: 3000 };
  const saved = { title: 'RegioJet', confirmationCode: 'RJ8821', checkIn: '2026-11-21', departureLocalTime: '09:19', lastImportSentAtMs: 1000 };

  it('fills a blank and records it', () => {
    const r = mergeWrite('reservations', saved, { seat: '12A', departureLocalTime: '09:19' }, o);
    expect(r.filled).toEqual([{ field: 'seat', from: null, to: '12A' }]);
    expect(r.changed).toEqual([]);
    expect(r.update).toMatchObject({ seat: '12A', lastImportSentAtMs: 2000 });
    expect((r.update.importHistory as any[])[0]).toEqual({ atMs: 3000, sentAtMs: 2000, source: 'email', changes: [{ field: 'seat', from: null, to: '12A' }] });
  });
  it('applies a changed value and records old → new', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '09:49' }, o);
    expect(r.changed).toEqual([{ field: 'departureLocalTime', from: '09:19', to: '09:49' }]);
    expect(r.update.departureLocalTime).toBe('09:49');
  });
  it('an email sent before the last one applied changes nothing', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '08:00', seat: '1A' }, { ...o, sentAtMs: 500 });
    expect(r).toMatchObject({ stale: true, update: {}, filled: [], changed: [] });
  });
  it('a field the person edited becomes a suggestion, never overwritten', () => {
    const r = mergeWrite('reservations', { ...saved, userEdited: ['departureLocalTime'] }, { departureLocalTime: '09:49' }, o);
    expect(r.changed).toEqual([]);
    expect(r.suggested).toEqual(['departureLocalTime']);
    expect(r.update.importSuggestions).toEqual({ departureLocalTime: '09:49' });
    expect(r.update.departureLocalTime).toBeUndefined();
  });
  it('user-edited blank becomes a suggestion (they cleared it on purpose)', () => {
    const r = mergeWrite('reservations', { ...saved, userEdited: ['seat'] }, { seat: '12A' }, o);
    expect(r.filled).toEqual([]);
    expect(r.update.importSuggestions).toEqual({ seat: '12A' });
  });
  it('a cancellation marks it cancelled and changes nothing else', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '10:00' }, { ...o, emailKind: 'cancellation' });
    expect(r.cancelled).toBe(true);
    expect(r.update).toEqual({ cancelledByImport: { sentAtMs: 2000 }, lastImportSentAtMs: 2000 });
  });
  it('a later confirmation clears an earlier cancellation', () => {
    const r = mergeWrite('reservations', { ...saved, cancelledByImport: { sentAtMs: 1500 } }, {}, { ...o, emailKind: 'change' });
    expect(r.update.cancelledByImport).toBeNull();
  });
  it('the calendar only fills blanks', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '09:49', seat: '3C' }, { ...o, source: 'calendar' });
    expect(r.changed).toEqual([]);
    expect(r.filled.map((f) => f.field)).toEqual(['seat']);
  });
  it('identical email changes nothing (no history entry)', () => {
    const r = mergeWrite('reservations', saved, { departureLocalTime: '09:19', confirmationCode: 'RJ8821' }, o);
    expect(r.filled).toEqual([]);
    expect(r.changed).toEqual([]);
    expect(r.update).toEqual({ lastImportSentAtMs: 2000 });
  });
  it('only whitelisted fields: never the owner, trip link, title or type', () => {
    const r = mergeWrite('reservations', saved, { ownerUid: 'x', tripId: 't9', title: 'Other', type: 'hotel', notes: 'n' }, o);
    expect(r.update).toEqual({ lastImportSentAtMs: 2000 });
  });
  it('a suggestion that now matches the saved value is cleared', () => {
    const r = mergeWrite('reservations', { ...saved, importSuggestions: { departureLocalTime: '09:19' } }, { seat: '9B' }, o);
    expect(r.update.importSuggestions).toEqual({});
  });
  it('history keeps the newest 20', () => {
    const old = Array.from({ length: 25 }, (_, i) => ({ atMs: i, sentAtMs: i, source: 'email', changes: [] }));
    const r = mergeWrite('reservations', { ...saved, importHistory: old }, { seat: '1A' }, o);
    expect((r.update.importHistory as any[]).length).toBe(HISTORY_KEEP);
    expect((r.update.importHistory as any[])[0].atMs).toBe(3000);
  });
  it('boarding passes: gate and seat change, flight number never', () => {
    const r = mergeWrite('boarding_passes', { flightNumber: 'KL1357', gate: 'D8' }, { flightNumber: 'KL9999', gate: 'D12', seat: '14C' }, o);
    expect(r.changed).toEqual([{ field: 'gate', from: 'D8', to: 'D12' }]);
    expect(r.filled).toEqual([{ field: 'seat', from: null, to: '14C' }]);
    expect(r.update.flightNumber).toBeUndefined();
  });
});

import { combineBookings, pickKeeper } from '../../functions/src/bookingMerge';

describe('combineBookings', () => {
  it('fills the kept booking’s blanks from the other, never overwrites', () => {
    const u = combineBookings('reservations', { confirmationCode: 'AB1234', seat: '' }, { confirmationCode: 'ZZ9999', seat: '4B', address: 'Main St' });
    expect(u).toMatchObject({ seat: '4B', address: 'Main St' });
    expect(u.confirmationCode).toBeUndefined();
  });
  it('keeps the trip link when the kept one had none, and clears the duplicate marker', () => {
    const u = combineBookings('reservations', { possibleDuplicateOf: 'x' }, { tripId: 't1', tripLink: 'auto' });
    expect(u).toMatchObject({ tripId: 't1', tripLink: 'auto', possibleDuplicateOf: null });
  });
  it('combines histories, newest first, capped', () => {
    const u = combineBookings('reservations', { importHistory: [{ atMs: 5 }] }, { importHistory: [{ atMs: 9 }, { atMs: 1 }] });
    expect((u.importHistory as { atMs: number }[]).map((h) => h.atMs)).toEqual([9, 5, 1]);
  });
});

describe('pickKeeper', () => {
  it('keeps the one with more filled fields', () => {
    expect(pickKeeper({ seat: '1', address: 'x' }, { seat: '1' })).toBe('a');
    expect(pickKeeper({}, { seat: '1' })).toBe('b');
  });
});

// ── Final review fixes (2026-12-12) ─────────────────────────────────────────
import { planImport } from '../../functions/src/bookingMerge';

describe('final review fixes', () => {
  const o = { source: 'email' as const, emailKind: 'reminder' as const, sentAtMs: 2000, nowMs: 3000 };
  it('I3: the same instant written differently is not a change', () => {
    const r = mergeWrite('boarding_passes', { flightNumber: 'KL1', departureTime: '2026-11-17T14:10:00.000Z' }, { departureTime: '2026-11-17T15:10:00+01:00' }, o);
    expect(r.changed).toEqual([]);
    expect(r.update.departureTime).toBeUndefined();
  });
  it('I4: an emailed boarding pass fills its barcode', () => {
    const r = mergeWrite('boarding_passes', { flightNumber: 'KL1' }, { barcode: 'M1OLSEN/MARK', barcodeFormat: 'pdf417' }, o);
    expect(r.filled.map((f) => f.field)).toEqual(['barcode', 'barcodeFormat']);
  });
  it('I5: two travellers on one booking — the ticket goes to the matching seat', () => {
    const wallet: Saved[] = [
      res('mark', { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2026-11-21', confirmationCode: 'RJ8821', seat: '12A' }),
      res('kelly', { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2026-11-21', confirmationCode: 'RJ8821', seat: '12B' }),
    ];
    expect(matchBooking({ collection: 'reservations', data: { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2026-11-21', confirmationCode: 'RJ8821', seat: '12B' } }, wallet, new Set()))
      .toEqual({ kind: 'sure', id: 'kelly' });
  });
  it('I2: a new booking is stamped with its email time', () => {
    const plan = planImport([{ collection: 'reservations', data: { type: 'hotel', title: 'Sacher', checkIn: '2026-11-24' }, emailKind: 'confirmation' }], [], { sentAtMs: 2000, nowMs: 3000 });
    expect(plan.creates[0].data.lastImportSentAtMs).toBe(2000);
  });
  it('raised M11: a "cancellation" for a booking we do not have is still kept — saved as cancelled, never lost', () => {
    const plan = planImport([{ collection: 'reservations', data: { type: 'hotel', title: 'Sacher', checkIn: '2026-11-24' }, emailKind: 'cancellation' }], [], { sentAtMs: 2000, nowMs: 3000 });
    expect(plan.creates).toHaveLength(1);
    expect(plan.creates[0].data.cancelledByImport).toEqual({ sentAtMs: 2000 });
  });
  it('planImport: sure → update, probably → create marked, new → create', () => {
    const wallet: Saved[] = [res('h1', { type: 'hotel', title: 'Hotel Sacher', checkIn: '2026-11-24', confirmationCode: 'SAC1234' })];
    const plan = planImport([
      { collection: 'reservations', data: { type: 'hotel', title: 'Hotel Sacher', checkIn: '2026-11-24', confirmationCode: 'SAC1234', address: 'Philharmoniker Str. 4' }, emailKind: 'reminder' },
      { collection: 'reservations', data: { type: 'restaurant', title: 'Lokál', checkIn: '2026-11-20' }, emailKind: 'confirmation' },
    ], wallet, { sentAtMs: 2000, nowMs: 3000 });
    expect(plan.updates.map((u) => [u.id, u.index])).toEqual([['h1', 0]]);
    expect(plan.updates[0].result.filled.map((f) => f.field)).toEqual(['address']);
    expect(plan.creates.map((c) => [c.index, c.probably])).toEqual([[1, false]]);
  });
});
