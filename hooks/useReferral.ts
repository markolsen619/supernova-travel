import { useCallback } from 'react';
import { Share } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useQuery } from '@tanstack/react-query';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase';
import { useAuthStore } from '@/stores/useAuthStore';
import { REFERRAL_SHARE_MESSAGE } from '@/utils/referral';

type ReferralInfo = { code: string; url: string; joined: number; earnedMonths: number; earnedThisYear: number; capped: boolean; ambassador: boolean; paid?: boolean | null };

/** Your invite link and counts (callable getReferralCode, which creates the code the first time). */
export function useReferral() {
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['referral', uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: async () => (await httpsCallable<void, ReferralInfo>(functions, 'getReferralCode')()).data,
  });
  const share = useCallback(async () => {
    if (!data) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await Share.share({ message: REFERRAL_SHARE_MESSAGE(data.url) }).catch(() => undefined);
  }, [data]);
  return { data, isLoading, isError, refetch, share };
}
