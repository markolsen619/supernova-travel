// __tests__/functions/legModes.test.ts
import { tripCities, cityNights, arrivalDays, legModes, legInputsChanged, sameModes, legBookings, type LegCity, type LegBooking } from '../../functions/src/legModes';

const city = (name: string, lat: number, lng: number, nights: number | null = 2): LegCity => ({ name, lat, lng, nights });
const PRG = city('Prague', 50.08, 14.43, 3);
const BUD = city('Budapest', 47.5, 19.04, 3);
const VIE = city('Vienna', 48.21, 16.37, 2);
const rail = (checkIn: string, placeCity: string, transitMode = 'train'): LegBooking => ({ kind: 'reservation', data: { checkIn, placeCity, transitMode, type: 'activity' } });
const flight = (localDate: string, destination: string): LegBooking => ({ kind: 'boarding_pass', data: { localDate, destination, departureTime: `${localDate}T09:00:00Z` } });

describe('tripCities', () => {
  it('reads destination then additionalDestinations', () => {
    const t = { destination: { name: 'Prague', lat: 50, lng: 14, nights: 3 }, additionalDestinations: [{ name: 'Budapest', lat: 47, lng: 19 }] };
    expect(tripCities(t)).toEqual([{ name: 'Prague', lat: 50, lng: 14, nights: 3 }, { name: 'Budapest', lat: 47, lng: 19, nights: null }]);
  });
});

describe('cityNights', () => {
  it('uses saved nights when every city has them', () => {
    expect(cityNights([PRG, BUD, VIE], [])).toEqual([3, 3, 2]);
  });
  it('falls back to days per city (last city minus its departure day)', () => {
    const cs = [city('A', 0, 0, null), city('B', 0, 1, null)];
    expect(cityNights(cs, [0, 0, 1, 1, 1])).toEqual([2, 2]);
  });
});

describe('arrivalDays', () => {
  it('start + nights before each city', () => {
    expect(arrivalDays('2026-11-18', [3, 3, 2])).toEqual(['2026-11-18', '2026-11-21', '2026-11-24']);
  });
  it('undated trip → all null', () => {
    expect(arrivalDays(null, [3, 3])).toEqual([null, null]);
  });
});

describe('legModes', () => {
  const cities = [PRG, BUD, VIE];
  const nights = [3, 3, 2];
  const start = '2026-11-18';
  it('length is cities − 1', () => {
    expect(legModes(cities, nights, start, [])).toEqual([null, null]);
  });
  it('a train ticket on the arrival day to the next city', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest')])).toEqual(['train', null]);
  });
  it('bus and ferry modes', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest', 'bus'), rail('2026-11-24', 'Wien', 'ferry')])).toEqual(['bus', 'ferry']);
  });
  it('city aliases (Wien = Vienna)', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-24', 'Wien')])).toEqual([null, 'train']);
  });
  it('wrong day is ignored (an overnight train booked the night before)', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-20', 'Budapest')])).toEqual([null, null]);
  });
  it('a flight whose destination airport is within 100 km', () => {
    expect(legModes(cities, nights, start, [flight('2026-11-21', 'BUD')])).toEqual(['plane', null]);
  });
  it('a flight to an airport beyond 100 km is not this leg', () => {
    expect(legModes(cities, nights, start, [flight('2026-11-21', 'CDG')])).toEqual([null, null]);
  });
  it('a reservation without transitMode (a hotel) never counts', () => {
    const hotel: LegBooking = { kind: 'reservation', data: { checkIn: '2026-11-21', placeCity: 'Budapest', type: 'hotel' } };
    expect(legModes(cities, nights, start, [hotel])).toEqual([null, null]);
  });
  it('priority: plane > train > ferry > bus when several match', () => {
    expect(legModes(cities, nights, start, [rail('2026-11-21', 'Budapest', 'bus'), rail('2026-11-21', 'Budapest'), flight('2026-11-21', 'BUD')])).toEqual(['plane', null]);
  });
  it('undated trip → all null', () => {
    expect(legModes(cities, nights, null, [rail('2026-11-21', 'Budapest')])).toEqual([null, null]);
  });
  it('single city → empty', () => {
    expect(legModes([PRG], [3], start, [])).toEqual([]);
  });
});

describe('legInputsChanged', () => {
  const t = { startDate: { toMillis: () => 1 }, startDay: '2026-11-18', destination: { name: 'Prague', nights: 3 }, additionalDestinations: [{ name: 'Budapest', nights: 2 }], collaborators: [] };
  it('created / deleted', () => {
    expect(legInputsChanged(undefined, t)).toBe(true);
    expect(legInputsChanged(t, undefined)).toBe(true);
  });
  it('a title change is not an input', () => {
    expect(legInputsChanged(t, { ...t, title: 'x' })).toBe(false);
  });
  it('nights, cities, start or members are inputs', () => {
    expect(legInputsChanged(t, { ...t, destination: { name: 'Prague', nights: 4 } })).toBe(true);
    expect(legInputsChanged(t, { ...t, startDay: '2026-11-19' })).toBe(true);
    expect(legInputsChanged(t, { ...t, collaborators: ['u2'] })).toBe(true);
  });
});

describe('sameModes', () => {
  it('compares arrays', () => {
    expect(sameModes(['train', null], ['train', null])).toBe(true);
    expect(sameModes(undefined, [])).toBe(false);
  });
});

describe('legBookings (who may decide a leg)', () => {
  const members = new Set(['u1', 'u2']);
  const bp = (ownerUid: string, extra: Record<string, unknown> = {}) => ({ kind: 'reservation' as const, data: { ownerUid, tripId: 't1', ...extra } });
  it('members’ bookings linked to the trip count', () => {
    expect(legBookings([bp('u1'), bp('u2')], 't1', members)).toHaveLength(2);
  });
  it('a booking its owner kept off the trip (sharedWithTrip false) never decides a mode', () => {
    expect(legBookings([bp('u1', { sharedWithTrip: false })], 't1', members)).toEqual([]);
  });
  it('non-members and other trips are left out', () => {
    expect(legBookings([bp('u9'), bp('u1', { tripId: 't2' })], 't1', members)).toEqual([]);
  });
});
