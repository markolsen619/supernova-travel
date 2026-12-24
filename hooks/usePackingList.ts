import { isTripMember } from '@/utils/tripAccess';
import { useEffect, useRef } from 'react';
import {
  collection,
  doc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { db } from '@/services/firebase';
import { addPackingItem, deletePackingItem, setPackingChecked } from '@/services/packing';
import { generatePackingList } from '@/services/packingTemplates';
import { packingCovered } from '@/utils/packingSuggestions';
import type { PackingItem, Trip } from '@/types';
import { onlineOnly } from '@/services/offline';

export async function fetchPackingItems(tripId: string): Promise<PackingItem[]> {
  const snap = await getDocs(query(collection(db, 'trips', tripId, 'packingItems'), orderBy('createdAt', 'asc')));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() }) as PackingItem);
}

/**
 * Fetches the packing list, silently seeds it from the generated template
 * the first time an owner opens a trip with none yet (mirrors
 * useTripCoverResolver's silent-once-owner-gated precedent), and exposes
 * add/toggle/delete. A non-owner just sees whatever's already there — no
 * separate "share" step, being a collaborator is what grants access at all
 * (firestore.rules).
 */
export function usePackingList(trip: Trip | undefined, isOwner: boolean, uid: string, extra: { label: string; category: string }[] = []) {
  const queryClient = useQueryClient();
  const tripId = trip?.id ?? null;
  const queryKey = ['packingItems', tripId];

  // Members only (firestore.rules): don't even ask for anyone else.
  const isMember = isTripMember(trip, uid);
  const itemsQuery = useQuery({
    queryKey,
    queryFn: () => fetchPackingItems(tripId!),
    enabled: !!tripId && isMember,
    staleTime: 2 * 60 * 1000,
  });

  const seeded = useRef(false);
  useEffect(() => {
    if (!trip || !isOwner || !itemsQuery.data || seeded.current) return;
    if (itemsQuery.data.length > 0) return;
    seeded.current = true;
    (async () => {
      // Templates plus the smart suggestions (spec 2026-11-12) — a new list starts with both, never duplicated.
      const base = generatePackingList(trip);
      const template = [...base, ...extra.filter((e) => !packingCovered(e.label, base.map((t) => t.label)))];
      const batch = writeBatch(db);
      template.forEach((item) => {
        const ref = doc(collection(db, 'trips', trip.id, 'packingItems'));
        batch.set(ref, {
          label: item.label,
          category: item.category,
          checked: false,
          isCustom: false,
          addedByUid: uid,
          createdAt: serverTimestamp(),
        });
      });
      await batch.commit();
      queryClient.invalidateQueries({ queryKey });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- queryKey is derived from tripId, already a dep via trip
  }, [trip, isOwner, itemsQuery.data, uid, queryClient]);

  const invalidate = () => queryClient.invalidateQueries({ queryKey });

  const addItem = useMutation({
    meta: { failure: "Couldn't add that to the list" },
    mutationFn: ({ label, category, addedByUid }: { label: string; category: string; addedByUid: string }) =>
      addPackingItem(tripId!, { label, category, addedByUid }),
    onSuccess: invalidate,
  });

  const toggleItem = useMutation({
    meta: { failure: "Couldn't update that item" },
    mutationFn: ({ itemId, checked }: { itemId: string; checked: boolean }) =>
      setPackingChecked(tripId!, itemId, checked),
    onMutate: async ({ itemId, checked }) => {
      const previous = queryClient.getQueryData<PackingItem[]>(queryKey);
      queryClient.setQueryData<PackingItem[]>(queryKey, (old) =>
        old?.map((item) => (item.id === itemId ? { ...item, checked } : item)),
      );
      return { previous };
    },
    onError: (_err, _vars, context) => {
      if (context?.previous) queryClient.setQueryData(queryKey, context.previous);
    },
    onSettled: invalidate,
  });

  const deleteItem = useMutation({
    meta: { failure: "Couldn't delete that item" },
    mutationFn: (itemId: string) => deletePackingItem(tripId!, itemId),
    onSuccess: invalidate,
  });

  return {
    items: itemsQuery.data ?? [],
    isLoading: itemsQuery.isLoading,
    // Offline (spec 2026-10-19): view only.
    addItem: onlineOnly(addItem),
    toggleItem: onlineOnly(toggleItem),
    deleteItem: onlineOnly(deleteItem),
  };
}
