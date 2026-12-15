import { useEffect } from 'react';
import { AppState } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/useAuthStore';
import { isPaidTier } from '@/utils/proFeatures';
import { autoCheckDue, markAutoRan, runFind } from '@/services/calendarBookings';

/** Find my bookings' daily re-check (spec): Pro, switched on, permitted, at most once a day, only new events. Silent. */
export function useCalendarAutoCheck() {
  const uid = useAuthStore((s) => s.user?.uid ?? '');
  const tier = useAuthStore((s) => s.tier);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!uid || !isPaidTier(tier)) return;
    let busy = false;
    const check = async () => {
      if (busy) return;
      busy = true;
      try {
        if (!(await autoCheckDue(uid))) return;
        await markAutoRan(uid);
        const r = await runFind(uid);
        if (r.added || r.updated) {
          queryClient.invalidateQueries({ queryKey: ['reservations'] });
          queryClient.invalidateQueries({ queryKey: ['boardingPasses'] });
          queryClient.invalidateQueries({ queryKey: ['tripBookings'] });
        }
      } catch {
        // Quiet: the next open tries again tomorrow.
      } finally {
        busy = false;
      }
    };
    check();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') check(); });
    return () => sub.remove();
  }, [uid, tier, queryClient]);
}
