// utils/cityPlaybackInput.ts
import { cityPhotos, type CityStopPhoto, type PlannedPhoto, type PlaybackCity } from '@/utils/cityPlayback';

type Dest = { name: string; countryCode?: string | null; nights?: number | null; lat?: number | null; lng?: number | null };
type Day = { id: string; dayNumber: number; destinationIndex?: number | null };

/** The trip's cities as playback steps: each visit is its own step (Prague → Vienna → Prague is three), with its own days. */
export function playbackCities(dests: Dest[], days: Day[], stops: { dayId: string; lat: number; lng: number }[], countryName: (code: string | null) => string): PlaybackCity[] {
  const out: PlaybackCity[] = [];
  dests.forEach((d, i) => {
    const dayIds = days.filter((x) => (x.destinationIndex ?? 0) === i).sort((a, b) => a.dayNumber - b.dayNumber).map((x) => x.id);
    const own = stops.filter((s) => dayIds.includes(s.dayId));
    const lat = typeof d.lat === 'number' ? d.lat : own.length ? own.reduce((n, s) => n + s.lat, 0) / own.length : null;
    const lng = typeof d.lng === 'number' ? d.lng : own.length ? own.reduce((n, s) => n + s.lng, 0) / own.length : null;
    if (lat == null || lng == null) return;
    out.push({ index: out.length, name: d.name, country: countryName(d.countryCode ?? null), countryCode: d.countryCode ?? null, nights: d.nights ?? null, lat, lng, dayIds, placeCount: own.length });
  });
  return out;
}

export function photosPerCity(
  cities: PlaybackCity[], days: { id: string; dayNumber: number }[],
  stops: { id: string; dayId: string; placeId: string | null; name: string; order: number }[],
  photosByStop: Record<string, { url: string; rating?: number | null }[]>, limit: number,
): PlannedPhoto[][] {
  return cities.map((city) => {
    const list: CityStopPhoto[] = [];
    for (const s of stops) {
      const dayIndex = city.dayIds.indexOf(s.dayId);
      if (dayIndex < 0) continue;
      for (const ph of photosByStop[s.id] ?? []) {
        list.push({ stopId: s.id, dayIndex, order: s.order, placeKey: s.placeId || s.id, placeName: s.name, rating: ph.rating ?? null, url: ph.url });
      }
    }
    return cityPhotos(list, limit);
  });
}
