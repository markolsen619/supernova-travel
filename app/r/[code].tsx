import { useEffect } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { savePendingReferral } from '@/services/pendingReferral';
import { parseReferralCode } from '@/utils/referral';
import { useAuthStore } from '@/stores/useAuthStore';

/** A referral link opened in the app (spec 2026-12-22): keep the code for the claim, then go on (sign-up or Home). */
export default function ReferralLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const user = useAuthStore((s) => s.user);
  useEffect(() => {
    const parsed = parseReferralCode(String(code ?? ''));
    void (async () => {
      if (parsed) await savePendingReferral(parsed);
      router.replace(user ? '/(tabs)' : '/(auth)/welcome');
    })();
  }, [code, user]);
  return null;
}
