// utils/cityPlayback.ts
import { greatCircleArc, haversineMeters } from '@/utils/tripRoutes';

/**
 * City-by-city playback (spec docs/superpowers/specs/2026-12-09-city-by-city-playback-design.md): a multi-city trip
 * plays as opening → per city (arrive, photos or a circle) → the leg to the next city by how they travelled → end.
 * Everything here is pure: TripMapView runs the clock (utils/cityClock) and moves the camera from these phases.
 */
export type LegMode = 'plane' | 'train' | 'bus' | 'ferry' | 'car';
export interface PlaybackCity { index: number; name: string; country: string; countryCode: string | null; nights: number | null; lat: number; lng: number; dayIds: string[]; placeCount: number }
export interface CityStopPhoto { stopId: string; dayIndex: number; order: number; placeKey: string; placeName: string; rating: number | null; url: string }
export interface PlannedPhoto { url: string; place: string }
export type Phase =
  | { kind: 'opening'; at: number; ms: number }
  | { kind: 'arrive'; city: number; at: number; ms: number }
  | { kind: 'photo'; city: number; photo: PlannedPhoto; n: number; at: number; ms: number }
  | { kind: 'circle'; city: number; at: number; ms: number }
  | { kind: 'leg'; from: number; to: number; mode: LegMode; km: number; at: number; ms: number }
  | { kind: 'end'; at: number; ms: number };
export interface CityPlan { phases: Phase[]; totalMs: number; cityStarts: number[] }

const MODES = new Set(['plane', 'train', 'bus', 'ferry']);
export const usesCityPlayback = (cityCount: number) => cityCount >= 2;

export function legModeAt(modes: unknown, i: number): LegMode {
  const m = Array.isArray(modes) ? modes[i] : null;
  return typeof m === 'string' && MODES.has(m) ? (m as LegMode) : 'car';
}

export function legDurationMs(km: number, film: boolean): number {
  if (film) return 3000;
  const t = Math.min(1, Math.max(0, (km - 200) / 600));
  return Math.round(4000 + t * 2000);
}

export const photoLimit = (film: boolean, cityCount: number) => (film || cityCount > 12 ? 3 : 5);

export function cityPhotos(photos: CityStopPhoto[], limit: number): PlannedPhoto[] {
  const ranked = [...photos].sort((a, b) =>
    (b.rating ?? -1) - (a.rating ?? -1) || a.dayIndex - b.dayIndex || a.order - b.order);
  const days = [...new Set(ranked.map((x) => x.dayIndex))].sort((a, b) => a - b);
  const out: CityStopPhoto[] = [];
  const usedPlaces = new Set<string>();
  const usedUrls = new Set<string>();
  // Pass 1: one per place, round-robin across days (each day offers its best unused place in turn).
  let progress = true;
  while (out.length < limit && progress) {
    progress = false;
    for (const d of days) {
      if (out.length >= limit) break;
      const next = ranked.find((x) => x.dayIndex === d && !usedPlaces.has(x.placeKey));
      if (next) { out.push(next); usedPlaces.add(next.placeKey); usedUrls.add(next.url); progress = true; }
    }
  }
  // Pass 2: only when short — the remaining photos in rank order.
  for (const x of ranked) {
    if (out.length >= limit) break;
    if (!usedUrls.has(x.url)) { out.push(x); usedUrls.add(x.url); }
  }
  return out.map((x) => ({ url: x.url, place: x.placeName }));
}

const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 'S'}`;

export function openingEyebrow(cities: PlaybackCity[], days: number): string {
  const countries = new Set(cities.map((x) => x.countryCode ?? x.country)).size;
  return [plural(cities.length, 'CITY').replace('CITYS', 'CITIES'), countries > 1 ? plural(countries, 'COUNTRY').replace('COUNTRYS', 'COUNTRIES') : null, plural(days, 'DAY')]
    .filter(Boolean).join(' · ');
}

export function arriveCard(c: PlaybackCity, last: boolean): string {
  const head = `${c.name.toUpperCase()} · ${c.country.toUpperCase()}`;
  return last || !c.nights ? head : `${head} · ${plural(c.nights, 'NIGHT')}`;
}

export function circleCard(c: PlaybackCity): string {
  const nights = c.nights ? ` · ${c.nights} night${c.nights === 1 ? '' : 's'}` : '';
  return `${c.name}${nights} · ${c.placeCount} place${c.placeCount === 1 ? '' : 's'}`;
}

export function legCard(mode: LegMode, to: PlaybackCity, km: number): string {
  return `By ${mode} to ${to.name} · ${Math.round(km / 10) * 10} km`;
}

export function cityPlan(cities: PlaybackCity[], modes: unknown, photosByCity: PlannedPhoto[][], film: boolean): CityPlan {
  const phases: Phase[] = [];
  const cityStarts: number[] = [];
  let at = 0;
  const push = (ph: Phase) => { phases.push(ph); at += ph.ms; };
  push({ kind: 'opening', at, ms: 3000 });
  cities.forEach((city, i) => {
    cityStarts.push(at);
    push({ kind: 'arrive', city: i, at, ms: film ? 2000 : 3000 });
    const photos = photosByCity[i] ?? [];
    if (photos.length) photos.forEach((photo, n) => push({ kind: 'photo', city: i, photo, n, at, ms: film ? 2000 : 2500 }));
    else push({ kind: 'circle', city: i, at, ms: 4000 });
    const next = cities[i + 1];
    if (next) {
      const km = haversineMeters(city, next) / 1000;
      push({ kind: 'leg', from: i, to: i + 1, mode: legModeAt(modes, i), km, at, ms: legDurationMs(km, film) });
    }
  });
  push({ kind: 'end', at, ms: 2000 });
  return { phases, totalMs: at, cityStarts };
}

export function phaseAt(plan: CityPlan, ms: number): { index: number; phase: Phase; t: number } {
  const clamped = Math.max(0, Math.min(ms, plan.totalMs));
  let index = plan.phases.findIndex((ph) => clamped < ph.at + ph.ms);
  if (index < 0) index = plan.phases.length - 1;
  const phase = plan.phases[index];
  return { index, phase, t: Math.min(1, Math.max(0, (clamped - phase.at) / (phase.ms || 1))) };
}

export function cityAt(plan: CityPlan, ms: number): number {
  let city = 0;
  plan.cityStarts.forEach((start, i) => { if (ms >= start) city = i; });
  return city;
}

/** The line a leg is drawn on: planes a high great-circle arc, trains / ferries a gentle curve, road modes a curve too
 * (TripMapView swaps in the cached road route when it has one). Endpoints are exact. */
export function legLine(from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: LegMode): [number, number][] {
  if (mode === 'plane') {
    const arc = greatCircleArc(from, to, 48);
    arc[0] = [from.lng, from.lat];
    arc[arc.length - 1] = [to.lng, to.lat];
    return arc;
  }
  const bulge = mode === 'train' || mode === 'ferry' ? 0.12 : 0.06;
  const mx = (from.lng + to.lng) / 2 - (to.lat - from.lat) * bulge;
  const my = (from.lat + to.lat) / 2 + (to.lng - from.lng) * bulge;
  const pts: [number, number][] = [];
  for (let k = 0; k <= 48; k++) {
    const t = k / 48;
    const u = 1 - t;
    pts.push([u * u * from.lng + 2 * u * t * mx + t * t * to.lng, u * u * from.lat + 2 * u * t * my + t * t * to.lat]);
  }
  return pts;
}

export function pointAlong(line: [number, number][], t: number): [number, number] {
  if (line.length === 0) return [0, 0];
  if (t <= 0) return line[0];
  if (t >= 1) return line[line.length - 1];
  const seg: number[] = [0];
  for (let k = 1; k < line.length; k++) {
    seg.push(seg[k - 1] + Math.hypot(line[k][0] - line[k - 1][0], line[k][1] - line[k - 1][1]));
  }
  const goal = t * seg[seg.length - 1];
  const k = seg.findIndex((s) => s >= goal);
  const f = (goal - seg[k - 1]) / (seg[k] - seg[k - 1] || 1);
  return [line[k - 1][0] + (line[k][0] - line[k - 1][0]) * f, line[k - 1][1] + (line[k][1] - line[k - 1][1]) * f];
}

/** Which legs are drawn at `ms` (1/0 each): the whole route during the opening and the end; otherwise the legs
 * travelled so far, including the one under way. */
export function legsShown(plan: CityPlan, ms: number, legCount: number): number[] {
  const { phase } = phaseAt(plan, ms);
  if (phase.kind === 'opening' || phase.kind === 'end') return Array.from({ length: legCount }, () => 1);
  const reached = phase.kind === 'leg' ? phase.from + 1 : cityAt(plan, ms);
  return Array.from({ length: legCount }, (_, i) => (i < reached ? 1 : 0));
}
