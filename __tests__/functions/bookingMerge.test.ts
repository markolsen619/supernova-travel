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
