import { useMemo } from 'react';
import { collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { useQuery } from '@tanstack/react-query';
import { db } from '@/services/firebase';
import { useDestinations } from '@/hooks/useDestinations';
import {
  editorialEyebrow,
  itineraryPreview,
  type PreviewRow,
} from '@/utils/onboardingShowcase';
import type { ActivityType } from '@/types';

export interface ShowcaseTrip {
  id: string;
  title: string;
  eyebrow: string;
  coverUrl: string;
}

const TEN_MINUTES = 10 * 60 * 1000;

/** Supernova's own public trips — never someone's real plans, so no dates or "Upcoming". */
async function fetchEditorialTrips() {
  const snap = await getDocs(query(
    collection(db, 'trips'),
    where('isEditorial', '==', true),
    where('visibility', '==', 'public'),
    limit(12),
  ));
  return snap.docs
    .map((d) => ({ id: d.id, ...d.data() }) as { id: string; title?: string; coverImageUrl?: string; moderationHidden?: boolean; destination: { name: string; countryCode?: string | null }; destinationKeys?: string[] })
    .filter((t): t is typeof t & { coverImageUrl: string } => typeof t.coverImageUrl === 'string' && !!t.coverImageUrl && !t.moderationHidden);
}

/** Day 1 of one editorial trip, for the AI slide. */
async function fetchDayOne(tripId: string): Promise<PreviewRow[]> {
  const days = await getDocs(query(collection(db, 'trips', tripId, 'days'), where('dayNumber', '==', 1), limit(1)));
  const day = days.docs[0];
  if (!day) return [];
  const acts = await getDocs(query(collection(day.ref, 'activities'), orderBy('order')));
  return itineraryPreview(acts.docs.map((a) => {
    const v = a.data();
    return { type: (v.type ?? 'activity') as ActivityType, title: String(v.title ?? ''), placeName: v.placeName ?? null, order: v.order ?? 0 };
  }));
}

/**
 * What the onboarding showcase shows (docs: CLAUDE.md, Onboarding): one editorial trip's first day for the AI slide.
 * The Discover and Community slides were dropped (first five minutes, 2026-12-22), and with them the travelers query
 * (up to 60 profile reads per sign-up — review I3).
 */
export function useOnboardingShowcase() {
  const { destinations } = useDestinations();

  const { data: rawTrips = [] } = useQuery({ queryKey: ['onboarding', 'editorialTrips'], queryFn: fetchEditorialTrips, staleTime: TEN_MINUTES });
  const featured = rawTrips[0] ?? null;
  const { data: dayOne = [] } = useQuery({
    queryKey: ['onboarding', 'dayOne', featured?.id],
    queryFn: () => fetchDayOne(featured!.id),
    enabled: !!featured,
    staleTime: TEN_MINUTES,
  });

  const countryBySlug = useMemo(
    () => Object.fromEntries(destinations.map((d) => [d.slug, d.countryName])),
    [destinations],
  );

  const trips: ShowcaseTrip[] = useMemo(
    () => rawTrips.map((t) => ({ id: t.id, title: String(t.title ?? ''), coverUrl: t.coverImageUrl, eyebrow: editorialEyebrow(t, countryBySlug) })),
    [rawTrips, countryBySlug],
  );

  return {
    trips,
    itinerary: featured ? { trip: trips.find((t) => t.id === featured.id) ?? null, rows: dayOne } : null,
  };
}
