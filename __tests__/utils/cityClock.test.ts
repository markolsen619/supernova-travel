// __tests__/utils/cityClock.test.ts
import { cityClock, CLOCK_IDLE, cityCamera, routeBounds } from '@/utils/cityClock';
import { cityPlan, legLine, type PlaybackCity } from '@/utils/cityPlayback';

const c = (index: number, name: string, lat: number, lng: number): PlaybackCity =>
  ({ index, name, country: 'X', countryCode: 'XX', nights: 2, lat, lng, dayIds: [], placeCount: 3 });
const cities = [c(0, 'Prague', 50.08, 14.43), c(1, 'Budapest', 47.5, 19.04)];
const plan = cityPlan(cities, ['train'], [[{ url: 'a', place: 'A' }], []], false);
const lines = [legLine(cities[0], cities[1], 'train')];

describe('cityClock', () => {
  it('play, tick, pause, resume, done', () => {
    let s = cityClock(CLOCK_IDLE, { type: 'play' });
    expect(s.status).toBe('playing');
    s = cityClock(s, { type: 'tick', dt: 1000, totalMs: plan.totalMs });
    expect(s.ms).toBe(1000);
    s = cityClock(s, { type: 'pause' });
    s = cityClock(s, { type: 'tick', dt: 1000, totalMs: plan.totalMs });
    expect(s.ms).toBe(1000);
    s = cityClock(cityClock(s, { type: 'play' }), { type: 'tick', dt: plan.totalMs, totalMs: plan.totalMs });
    expect(s).toEqual({ status: 'done', ms: plan.totalMs });
  });
  it('play after done restarts', () => {
    expect(cityClock({ status: 'done', ms: 99 }, { type: 'play' })).toEqual({ status: 'playing', ms: 0 });
  });
  it('seek clamps and keeps playing', () => {
    expect(cityClock({ status: 'paused', ms: 0 }, { type: 'seek', ms: -5 })).toEqual({ status: 'playing', ms: 0 });
  });
  it('stop resets', () => expect(cityClock({ status: 'playing', ms: 500 }, { type: 'stop' })).toEqual(CLOCK_IDLE));
  it('clock ignores media: ticks need only dt and the total (a photo that never loads cannot stall it)', () => {
    const s = cityClock({ status: 'playing', ms: 0 }, { type: 'tick', dt: 2500, totalMs: plan.totalMs });
    expect(s.ms).toBe(2500);
  });
});

describe('cityCamera', () => {
  it('opening frames the whole route from above', () => {
    const cam = cityCamera(plan, cities, lines, 100);
    expect(cam.pitch).toBe(0);
    expect(cam.zoom).toBeLessThan(8);
  });
  it('arrive ends close over the city', () => {
    const arrive = plan.phases.find((p) => p.kind === 'arrive')!;
    const cam = cityCamera(plan, cities, lines, arrive.at + arrive.ms - 1);
    expect(cam.zoom).toBeCloseTo(12.5, 0);
    expect(cam.center[0]).toBeCloseTo(cities[0].lng, 1);
  });
  it('camera at a paused leg position follows the icon on the line', () => {
    const leg = plan.phases.find((p) => p.kind === 'leg')!;
    const mid = cityCamera(plan, cities, lines, leg.at + leg.ms / 2);
    expect(mid.center[0]).toBeGreaterThan(cities[0].lng);
    expect(mid.center[0]).toBeLessThan(cities[1].lng);
    // The same ms always gives the same camera (pause/resume can't jump).
    expect(cityCamera(plan, cities, lines, leg.at + leg.ms / 2)).toEqual(mid);
  });
  it('photo phases drift the bearing slowly', () => {
    const photo = plan.phases.find((p) => p.kind === 'photo')!;
    const a = cityCamera(plan, cities, lines, photo.at).bearing;
    const b = cityCamera(plan, cities, lines, photo.at + photo.ms - 1).bearing;
    expect(Math.abs(b - a)).toBeGreaterThan(0);
    expect(Math.abs(b - a)).toBeLessThanOrEqual(20);
  });
});

describe('routeBounds', () => {
  it('covers every city', () => {
    const b = routeBounds(cities);
    expect(b.sw).toEqual([14.43, 47.5]);
    expect(b.ne).toEqual([19.04, 50.08]);
  });
});

describe('cityCamera continuity across phases (final review I4)', () => {
  const near = (a: { center: [number, number]; zoom: number; pitch: number; bearing: number }, b: typeof a) => {
    expect(Math.abs(a.zoom - b.zoom)).toBeLessThan(0.3);
    expect(Math.abs(a.pitch - b.pitch)).toBeLessThan(3);
    expect(Math.abs(a.bearing - b.bearing)).toBeLessThan(3);
    expect(Math.abs(a.center[0] - b.center[0])).toBeLessThan(0.05);
    expect(Math.abs(a.center[1] - b.center[1])).toBeLessThan(0.05);
  };
  it('leaving a city: the leg starts where the stay ended', () => {
    const leg = plan.phases.find((p) => p.kind === 'leg')!;
    near(cityCamera(plan, cities, lines, leg.at - 1), cityCamera(plan, cities, lines, leg.at));
  });
  it('the end starts where the last city ended', () => {
    const end = plan.phases[plan.phases.length - 1];
    near(cityCamera(plan, cities, lines, end.at - 1), cityCamera(plan, cities, lines, end.at));
  });
  it('arriving: the arrive starts where the leg ended', () => {
    const arrive2 = plan.phases.filter((p) => p.kind === 'arrive')[1];
    near(cityCamera(plan, cities, lines, arrive2.at - 1), cityCamera(plan, cities, lines, arrive2.at));
  });
});

describe('the first dive goes straight to the first city (owner, 2026-12-11)', () => {
  it('the camera is over the first city before it zooms in', () => {
    const arrive = plan.phases.find((p) => p.kind === 'arrive')!;
    const early = cityCamera(plan, cities, lines, arrive.at + arrive.ms * 0.4);
    // Already (nearly) centred on Prague…
    expect(Math.abs(early.center[0] - cities[0].lng)).toBeLessThan(0.15);
    expect(Math.abs(early.center[1] - cities[0].lat)).toBeLessThan(0.15);
    // …while still pulled back: no close-up over a point between the overview's centre and Prague.
    expect(early.zoom).toBeLessThan(8);
  });
});
