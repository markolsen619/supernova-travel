// utils/cityClock.ts
import { phaseAt, pointAlong, type CityPlan, type PlaybackCity } from '@/utils/cityPlayback';

/** The city-by-city playback's clock (pure). Only time moves it — never media — so a slow photo can't stall it. */
export interface CityClock { status: 'idle' | 'playing' | 'paused' | 'done'; ms: number }
export type ClockAction =
  | { type: 'play' } | { type: 'pause' } | { type: 'stop' }
  | { type: 'tick'; dt: number; totalMs: number }
  | { type: 'seek'; ms: number };
export const CLOCK_IDLE: CityClock = { status: 'idle', ms: 0 };

export function cityClock(s: CityClock, a: ClockAction): CityClock {
  switch (a.type) {
    case 'play': return s.status === 'done' || s.status === 'idle' ? { status: 'playing', ms: s.status === 'done' ? 0 : s.ms } : { ...s, status: 'playing' };
    case 'pause': return s.status === 'playing' ? { ...s, status: 'paused' } : s;
    case 'stop': return CLOCK_IDLE;
    case 'seek': return { status: 'playing', ms: Math.max(0, a.ms) };
    case 'tick': {
      if (s.status !== 'playing') return s;
      const ms = s.ms + a.dt;
      return ms >= a.totalMs ? { status: 'done', ms: a.totalMs } : { ...s, ms };
    }
  }
}

export interface CityCamera { center: [number, number]; zoom: number; pitch: number; bearing: number }

export function routeBounds(cities: PlaybackCity[]): { ne: [number, number]; sw: [number, number] } {
  const lngs = cities.map((c) => c.lng);
  const lats = cities.map((c) => c.lat);
  return { sw: [Math.min(...lngs), Math.min(...lats)], ne: [Math.max(...lngs), Math.max(...lats)] };
}

const CITY_ZOOM = 12.5;
const CITY_PITCH = 45;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (t: number) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** A zoom that roughly fits a span of degrees on a phone (Mapbox: 360° at zoom 0, ~390 pt wide). */
function zoomForSpan(deg: number): number {
  return Math.max(2, Math.min(10, Math.log2(360 / Math.max(deg, 0.01)) - 0.6));
}

/** Where the camera is at `ms` — a pure function of time, so a pause or a seek never makes it jump. */
export function cityCamera(plan: CityPlan, cities: PlaybackCity[], legLines: [number, number][][], ms: number): CityCamera {
  const { phase, t } = phaseAt(plan, ms);
  const b = routeBounds(cities);
  const overview: CityCamera = {
    center: [(b.sw[0] + b.ne[0]) / 2, (b.sw[1] + b.ne[1]) / 2],
    zoom: zoomForSpan(Math.max(b.ne[0] - b.sw[0], (b.ne[1] - b.sw[1]) * 1.6)),
    pitch: 0, bearing: 0,
  };
  const over = (i: number, bearing: number): CityCamera => ({ center: [cities[i].lng, cities[i].lat], zoom: CITY_ZOOM, pitch: CITY_PITCH, bearing });
  // The camera at the end of a city's stay (photos / circle drift to 20°): where its leg and the end both start.
  const stayEnd = (i: number): CityCamera => over(i, 20);
  const blend = (from: CityCamera, to: CityCamera, e: number): CityCamera => ({
    center: [lerp(from.center[0], to.center[0], e), lerp(from.center[1], to.center[1], e)],
    zoom: lerp(from.zoom, to.zoom, e), pitch: lerp(from.pitch, to.pitch, e), bearing: lerp(from.bearing, to.bearing, e),
  });
  switch (phase.kind) {
    case 'opening':
      return overview;
    case 'end':
      // Ease out of the last city to the whole route, never a cut.
      return blend(stayEnd(cities.length - 1), overview, ease(t));
    case 'arrive': {
      const prevLeg = plan.phases.find((p) => p.kind === 'leg' && p.to === phase.city);
      const from = prevLeg ? { center: [cities[phase.city].lng, cities[phase.city].lat] as [number, number], zoom: 8, pitch: 30, bearing: 0 } : overview;
      const to = over(phase.city, 0);
      // Slide over the city first, then dive: zooming while still moving made the first dive look like it landed on a
      // random spot between the overview's centre and the city before sweeping across (owner, 2026-12-11).
      const move = ease(Math.min(1, t / 0.35));
      const dive = ease(Math.max(0, (t - 0.3) / 0.7));
      return {
        center: [lerp(from.center[0], to.center[0], move), lerp(from.center[1], to.center[1], move)],
        zoom: lerp(from.zoom, to.zoom, dive), pitch: lerp(from.pitch, to.pitch, dive), bearing: 0,
      };
    }
    case 'photo':
    case 'circle': {
      // A slow ~20° drift across the city's whole stay (all its photo / circle phases), never a spin.
      const stay = plan.phases.filter((p) => (p.kind === 'photo' || p.kind === 'circle') && p.city === phase.city);
      const start = stay[0].at;
      const span = stay.reduce((n, p) => n + p.ms, 0);
      return over(phase.city, ((ms - start) / (span || 1)) * 20);
    }
    case 'leg': {
      const line = legLines[phase.from] ?? [[cities[phase.from].lng, cities[phase.from].lat], [cities[phase.to].lng, cities[phase.to].lat]];
      const [lng, lat] = pointAlong(line, ease(t));
      const spanDeg = Math.max(Math.abs(cities[phase.to].lng - cities[phase.from].lng), Math.abs(cities[phase.to].lat - cities[phase.from].lat) * 1.6);
      // Lift off the city, cruise framing the leg, settle toward the next city's approach.
      const cruise = Math.min(zoomForSpan(spanDeg * 1.4), 9);
      // Lift off from exactly where the stay ended (zoom 12.5, pitch 45, bearing 20), cruise, then settle at the next
      // city's approach (zoom 8, pitch 30) — where its arrive starts.
      const start = stayEnd(phase.from);
      if (t < 0.2) {
        const e = ease(t / 0.2);
        return { center: [lng, lat], zoom: lerp(start.zoom, cruise, e), pitch: lerp(start.pitch, 30, e), bearing: lerp(start.bearing, 0, e) };
      }
      const zoom = t > 0.8 ? lerp(cruise, 8, ease((t - 0.8) / 0.2)) : cruise;
      return { center: [lng, lat], zoom, pitch: 30, bearing: 0 };
    }
  }
}
