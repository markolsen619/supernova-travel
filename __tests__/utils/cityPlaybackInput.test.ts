// __tests__/utils/cityPlaybackInput.test.ts
import { playbackCities, photosPerCity } from '@/utils/cityPlaybackInput';

const dests = [
  { name: 'Prague', countryCode: 'CZ', nights: 2, lat: 50.08, lng: 14.43 },
  { name: 'Vienna', countryCode: 'AT', nights: 1, lat: 48.21, lng: 16.37 },
  { name: 'Prague', countryCode: 'CZ', nights: 1, lat: 50.08, lng: 14.43 },
];
const days = [
  { id: 'd1', dayNumber: 1, destinationIndex: 0 }, { id: 'd2', dayNumber: 2, destinationIndex: 0 },
  { id: 'd3', dayNumber: 3, destinationIndex: 1 }, { id: 'd4', dayNumber: 4, destinationIndex: 2 }, { id: 'd5', dayNumber: 5, destinationIndex: 2 },
];
const stops = [
  { id: 's1', dayId: 'd1', placeId: 'p1', name: 'Old Town', order: 0, lat: 50.087, lng: 14.42 },
  { id: 's3', dayId: 'd3', placeId: 'p3', name: 'Belvedere', order: 0, lat: 48.19, lng: 16.38 },
  { id: 's4', dayId: 'd4', placeId: 'p4', name: 'Castle', order: 0, lat: 50.09, lng: 14.40 },
];
const countryName = (c: string | null) => ({ CZ: 'Czechia', AT: 'Austria' } as Record<string, string>)[c ?? ''] ?? '';

describe('playbackCities', () => {
  it('one entry per visit, in route order, with its own days and placed-stop count', () => {
    const out = playbackCities(dests, days, stops, countryName);
    expect(out.map((c) => [c.name, c.dayIds, c.placeCount])).toEqual([
      ['Prague', ['d1', 'd2'], 1], ['Vienna', ['d3'], 1], ['Prague', ['d4', 'd5'], 1],
    ]);
    expect(out[0].country).toBe('Czechia');
  });
  it('a city with no position uses the average of its stops', () => {
    const out = playbackCities([{ ...dests[0], lat: null, lng: null }, dests[1]], days.slice(0, 3), stops, countryName);
    expect(out[0].lat).toBeCloseTo(50.087);
  });
  it('a city with no position and no stops is dropped', () => {
    const out = playbackCities([{ name: 'Nowhere', countryCode: null, nights: 1, lat: null, lng: null }, dests[1]], [{ id: 'd3', dayNumber: 1, destinationIndex: 1 }], stops, countryName);
    expect(out.map((c) => c.name)).toEqual(['Vienna']);
    expect(out[0].index).toBe(0);
  });
});

describe('photosPerCity', () => {
  it('same city twice: each visit gets only its own days’ photos', () => {
    const cities = playbackCities(dests, days, stops, countryName);
    const photos = { s1: [{ url: 'old.jpg', rating: 5 }], s4: [{ url: 'castle.jpg', rating: 4 }], s3: [] };
    const out = photosPerCity(cities, days, stops, photos, 5);
    expect(out.map((ps) => ps.map((p) => p.url))).toEqual([['old.jpg'], [], ['castle.jpg']]);
  });
});
