// __tests__/utils/cityPlayback.test.ts
import {
  usesCityPlayback, legModeAt, legDurationMs, photoLimit, cityPhotos, openingEyebrow, arriveCard, circleCard, legCard,
  cityPlan, phaseAt, cityAt, legLine, pointAlong, legsShown, type PlaybackCity, type CityStopPhoto,
} from '@/utils/cityPlayback';

const c = (index: number, name: string, country: string, nights: number | null, lat: number, lng: number, placeCount = 5): PlaybackCity =>
  ({ index, name, country, countryCode: country.slice(0, 2).toUpperCase(), nights, lat, lng, dayIds: [`d${index}`], placeCount });
const PRG = c(0, 'Prague', 'Czechia', 3, 50.08, 14.43);
const BUD = c(1, 'Budapest', 'Hungary', 3, 47.5, 19.04);
const VIE = c(2, 'Vienna', 'Austria', 2, 48.21, 16.37, 9);
const p = (stopId: string, dayIndex: number, order: number, placeKey: string, rating: number | null, url = `${stopId}.jpg`): CityStopPhoto =>
  ({ stopId, dayIndex, order, placeKey, placeName: placeKey, rating, url });

describe('usesCityPlayback', () => {
  it('two or more cities', () => {
    expect(usesCityPlayback(1)).toBe(false);
    expect(usesCityPlayback(2)).toBe(true);
  });
});

describe('legModeAt', () => {
  it('reads a stored mode', () => expect(legModeAt(['train', 'plane'], 1)).toBe('plane'));
  it('null, unknown or out of range → car', () => {
    expect(legModeAt(['train', null], 1)).toBe('car');
    expect(legModeAt(['rocket'], 0)).toBe('car');
    expect(legModeAt(['train'], 3)).toBe('car');
    expect(legModeAt(undefined, 0)).toBe('car');
  });
});

describe('legDurationMs', () => {
  it('4 s up to 200 km, 6 s from 800 km, linear between', () => {
    expect(legDurationMs(150, false)).toBe(4000);
    expect(legDurationMs(500, false)).toBe(5000);
    expect(legDurationMs(1200, false)).toBe(6000);
  });
  it('film legs are 3 s', () => expect(legDurationMs(1200, true)).toBe(3000));
});

describe('photoLimit', () => {
  it('5 playback, 3 film, 3 when > 12 cities', () => {
    expect(photoLimit(false, 7)).toBe(5);
    expect(photoLimit(true, 7)).toBe(3);
    expect(photoLimit(false, 13)).toBe(3);
  });
});

describe('cityPhotos', () => {
  it('highest rating first, unrated last', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', null), p('b', 0, 1, 'B', 5), p('c', 0, 2, 'C', 3)], 5);
    expect(out.map((x) => x.place)).toEqual(['B', 'C', 'A']);
  });
  it('one photo per place on the first pass', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5, 'a1.jpg'), p('a', 0, 0, 'A', 5, 'a2.jpg'), p('b', 0, 1, 'B', 4)], 2);
    expect(out.map((x) => x.url)).toEqual(['a1.jpg', 'b.jpg']);
  });
  it('second pass fills up when places run out', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5, 'a1.jpg'), p('a', 0, 0, 'A', 5, 'a2.jpg')], 3);
    expect(out.map((x) => x.url)).toEqual(['a1.jpg', 'a2.jpg']);
  });
  it('round-robin across days', () => {
    const out = cityPhotos([p('a', 0, 0, 'A', 5), p('b', 0, 1, 'B', 5), p('c', 1, 0, 'C', 4)], 2);
    expect(out.map((x) => x.place)).toEqual(['A', 'C']);
  });
  it('respects the limit and handles none', () => {
    expect(cityPhotos([], 5)).toEqual([]);
    expect(cityPhotos([p('a', 0, 0, 'A', 1), p('b', 0, 1, 'B', 1), p('c', 0, 2, 'C', 1)], 2)).toHaveLength(2);
  });
  it('same city twice: each visit only gets the photos passed for it', () => {
    // The caller groups photos by city *visit* (PlaybackCity.dayIds); this pins that cityPhotos never mixes inputs.
    expect(cityPhotos([p('x', 0, 0, 'X', 5)], 5).map((q) => q.place)).toEqual(['X']);
  });
});

describe('cards', () => {
  it('opening eyebrow with and without countries', () => {
    expect(openingEyebrow([PRG, BUD, VIE], 17)).toBe('3 CITIES · 3 COUNTRIES · 17 DAYS');
    expect(openingEyebrow([VIE, { ...VIE, index: 1, name: 'Salzburg' }], 4)).toBe('2 CITIES · 4 DAYS');
  });
  it('arrive card, last city without nights', () => {
    expect(arriveCard(PRG, false)).toBe('PRAGUE · CZECHIA · 3 NIGHTS');
    expect(arriveCard({ ...PRG, nights: 1 }, false)).toBe('PRAGUE · CZECHIA · 1 NIGHT');
    expect(arriveCard(VIE, true)).toBe('VIENNA · AUSTRIA');
  });
  it('circle card', () => expect(circleCard(VIE)).toBe('Vienna · 2 nights · 9 places'));
  it('leg card rounds km to 10', () => expect(legCard('train', BUD, 443)).toBe('By train to Budapest · 440 km'));
});

describe('cityPlan', () => {
  const photos = [[{ url: 'a', place: 'A' }, { url: 'b', place: 'B' }], [], [{ url: 'c', place: 'C' }]];
  it('phase order: opening, arrive, photos | circle, leg … end', () => {
    const plan = cityPlan([PRG, BUD, VIE], ['train', null], photos, false);
    expect(plan.phases.map((x) => x.kind)).toEqual(['opening', 'arrive', 'photo', 'photo', 'leg', 'arrive', 'circle', 'leg', 'arrive', 'photo', 'end']);
  });
  it('durations and total (playback)', () => {
    const plan = cityPlan([PRG, BUD], ['train'], [[{ url: 'a', place: 'A' }], []], false);
    // 3000 + 3000 + 2500 + leg(~443 km → 4738) + 3000 + 4000 + 2000
    const leg = plan.phases.find((x) => x.kind === 'leg')!;
    expect(leg.ms).toBeGreaterThan(4000);
    expect(leg.ms).toBeLessThan(6000);
    expect(plan.totalMs).toBe(3000 + 3000 + 2500 + leg.ms + 3000 + 4000 + 2000);
  });
  it('film timings', () => {
    const plan = cityPlan([PRG, BUD], ['plane'], [[{ url: 'a', place: 'A' }], []], true);
    expect(plan.phases.filter((x) => x.kind === 'arrive').every((x) => x.ms === 2000)).toBe(true);
    expect(plan.phases.find((x) => x.kind === 'photo')!.ms).toBe(2000);
    expect(plan.phases.find((x) => x.kind === 'leg')!.ms).toBe(3000);
  });
  it('legs carry their mode (missing → car)', () => {
    const plan = cityPlan([PRG, BUD, VIE], ['train'], [[], [], []], false);
    expect(plan.phases.filter((x) => x.kind === 'leg').map((x) => (x as { mode: string }).mode)).toEqual(['train', 'car']);
  });
  it('cityStarts point at each arrive phase', () => {
    const plan = cityPlan([PRG, BUD, VIE], [], photos, false);
    expect(plan.cityStarts).toEqual(plan.phases.filter((x) => x.kind === 'arrive').map((x) => x.at));
  });
});

describe('phaseAt / cityAt', () => {
  const plan = cityPlan([PRG, BUD], ['train'], [[{ url: 'a', place: 'A' }], []], false);
  it('finds the phase and the fraction through it', () => {
    expect(phaseAt(plan, 0).phase.kind).toBe('opening');
    const at = phaseAt(plan, 3000 + 1500);
    expect(at.phase.kind).toBe('arrive');
    expect(at.t).toBeCloseTo(0.5);
    expect(phaseAt(plan, plan.totalMs + 10).phase.kind).toBe('end');
  });
  it('cityAt is the latest city whose arrive has started', () => {
    expect(cityAt(plan, 0)).toBe(0);
    expect(cityAt(plan, plan.cityStarts[1] + 1)).toBe(1);
  });
});

describe('legLine / pointAlong', () => {
  it('starts and ends at the cities', () => {
    for (const mode of ['train', 'plane', 'car'] as const) {
      const line = legLine(PRG, BUD, mode);
      expect(line[0]).toEqual([PRG.lng, PRG.lat]);
      expect(line[line.length - 1]).toEqual([BUD.lng, BUD.lat]);
    }
  });
  it('pointAlong ends', () => {
    const line = legLine(PRG, BUD, 'train');
    expect(pointAlong(line, 0)).toEqual(line[0]);
    expect(pointAlong(line, 1)).toEqual(line[line.length - 1]);
  });
});

describe('legsShown (which legs are drawn)', () => {
  const plan = cityPlan([PRG, BUD, VIE], ['train', 'train'], [[], [], []], false);
  const legs = plan.phases.filter((p) => p.kind === 'leg');
  it('the opening and the end show the whole route', () => {
    expect(legsShown(plan, 10, 2)).toEqual([1, 1]);
    expect(legsShown(plan, plan.totalMs - 1, 2)).toEqual([1, 1]);
  });
  it('in a city: legs already travelled', () => {
    expect(legsShown(plan, plan.cityStarts[0] + 10, 2)).toEqual([0, 0]);
    expect(legsShown(plan, plan.cityStarts[1] + 10, 2)).toEqual([1, 0]);
  });
  it('during a leg: that leg is drawn', () => {
    expect(legsShown(plan, legs[1].at + 10, 2)).toEqual([1, 1]);
  });
});
