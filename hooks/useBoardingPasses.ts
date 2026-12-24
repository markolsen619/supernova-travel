import { loadFailed } from '@/utils/loadFailed';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { collection, query, where, getDocs, addDoc, doc, updateDoc, deleteDoc, orderBy } from 'firebase/firestore';
import { db } from '@/services/firebase';
import { useAuthStore } from '@/stores/useAuthStore';
import { BoardingPass } from '@/types';

export function useBoardingPasses() {
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const queryClient = useQueryClient();

  const listQuery = useQuery({
    queryKey: ['boardingPasses', uid],
    enabled: !!uid,
    staleTime: 1000 * 60 * 2,
    queryFn: async () => {
      if (!uid) return [];
      const q = query(
        collection(db, 'boarding_passes'),
        where('ownerUid', '==', uid),
        orderBy('departureTime', 'asc'),
      );
      const snap = await getDocs(q);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() } as BoardingPass));
    },
  });
  const { data: boardingPasses = [], isLoading, refetch } = listQuery;

  const addPass = useMutation({
    mutationFn: async (pass: Omit<BoardingPass, 'id'>) => {
      const ref = await addDoc(collection(db, 'boarding_passes'), pass);
      return ref.id;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['boardingPasses', uid] });
      // Edits and deletes show on the trip page (useTripBookings).
      queryClient.invalidateQueries({ queryKey: ['tripBookings'] });
    },
  });

  const updatePass = useMutation({
    mutationFn: async ({ id, ...updates }: Partial<BoardingPass> & { id: string }) => {
      await updateDoc(doc(db, 'boarding_passes', id), updates);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['boardingPasses', uid] });
      // Edits and deletes show on the trip page (useTripBookings).
      queryClient.invalidateQueries({ queryKey: ['tripBookings'] });
    },
  });

  const deletePass = useMutation({
    meta: { failure: "Couldn't delete this boarding pass" },
    mutationFn: async (passId: string) => {
      await deleteDoc(doc(db, 'boarding_passes', passId));
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['boardingPasses', uid] });
      // Edits and deletes show on the trip page (useTripBookings).
      queryClient.invalidateQueries({ queryKey: ['tripBookings'] });
    },
  });

  return { boardingPasses, isLoading, isError: loadFailed(listQuery), refetch, addPass, updatePass, deletePass };
}
