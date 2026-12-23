import { useEffect } from 'react';
import { router, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/useAuthStore';
import { claimPendingReferral } from '@/services/referral';

/** After sign-up: claim a waiting referral once and show "A month of Pro, from {First}" (spec 2026-12-22). */
export function useReferralClaim() {
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!uid) return;
    // After the trip-invite claim has read the clipboard / install referrer (usePendingInviteClaim, same layout).
    const timer = setTimeout(async () => {
      const res = await claimPendingReferral(uid);
      if (res?.status !== 'granted') return;
      useAuthStore.getState().setTier('pro');
      useAuthStore.getState().setServerTier('pro');
      try {
        const Purchases = (await import('react-native-purchases')).default;
        await Purchases.invalidateCustomerInfoCache();
        await Purchases.getCustomerInfo();
      } catch { /* next launch reads it */ }
      queryClient.invalidateQueries({ queryKey: ['referral', uid] });
      router.push(`/pro-gift?kind=referral&from=${encodeURIComponent(res.inviterFirstName ?? '')}&ends=${res.endsAtMs ?? ''}` as Href);
    }, 2500);
    return () => clearTimeout(timer);
  }, [uid, queryClient]);
}
