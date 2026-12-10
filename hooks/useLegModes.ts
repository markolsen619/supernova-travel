// hooks/useLegModes.ts
import { doc, getDoc } from 'firebase/firestore';
import { useQuery } from '@tanstack/react-query';
import { db } from '@/services/firebase';

/**
 * Each leg's travel mode for the city-by-city playback (`trips/{id}/travel/legModes`, server-written —
 * functions/src/legModes.ts). Unknown until it loads; a missing doc or a refused read is `null`, which draws cars.
 */
export function useLegModes(tripId: string, enabled: boolean): unknown {
  const { data } = useQuery({
    queryKey: ['legModes', tripId],
    enabled: enabled && !!tripId,
    staleTime: 10 * 60 * 1000,
    queryFn: async () => {
      const snap = await getDoc(doc(db, 'trips', tripId, 'travel', 'legModes')).catch(() => null);
      return snap?.exists() ? (snap.get('modes') ?? null) : null;
    },
  });
  return data ?? null;
}
