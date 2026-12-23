import { useEffect } from 'react';
import { AppState } from 'react-native';
import { router, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/useAuthStore';
import { claimPendingReferral } from '@/services/referral';
import { readWaitingLinksOnce } from '@/services/pendingInvite';

/**
 * After sign-up: claim a waiting referral once and show "A month of Pro, from {First}" (spec 2026-12-22). Waits for
 * the shared clipboard / Play referrer read to finish (final review I4 — a fixed timer lost codes behind iOS's paste
 * question), and tries again whenever the app comes back to the foreground until the claim has an answer.
 */
export function useReferralClaim() {
  const user = useAuthStore((s) => s.user);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!user) return;
    const uid = user.uid;
    let busy = false;
    let cancelled = false;
    const attempt = async () => {
      if (busy || cancelled) return;
      busy = true;
      try {
        const parsed = Date.parse(user.metadata?.creationTime ?? '');
        await readWaitingLinksOnce(uid, Number.isNaN(parsed) ? null : parsed);
        const res = await claimPendingReferral(uid);
        if (cancelled || res?.status !== 'granted') return;
        useAuthStore.getState().setTier('pro');
        useAuthStore.getState().setServerTier('pro');
        try {
          const Purchases = (await import('react-native-purchases')).default;
          await Purchases.invalidateCustomerInfoCache();
          await Purchases.getCustomerInfo();
        } catch { /* next launch reads it */ }
        queryClient.invalidateQueries({ queryKey: ['referral', uid] });
        router.push(`/pro-gift?kind=referral&from=${encodeURIComponent(res.inviterFirstName ?? '')}&ends=${res.endsAtMs ?? ''}` as Href);
      } finally {
        busy = false;
      }
    };
    void attempt();
    const sub = AppState.addEventListener('change', (state) => { if (state === 'active') void attempt(); });
    return () => { cancelled = true; sub.remove(); };
  }, [user, queryClient]);
}
