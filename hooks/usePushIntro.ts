import { useEffect } from 'react';
import { router, useRootNavigationState, type Href } from 'expo-router';
import { useAuthStore } from '@/stores/useAuthStore';
import { usePushIntroStore } from '@/stores/usePushIntroStore';
import { pushIntroState } from '@/services/push';
import { pushIntroMoment } from '@/utils/pushIntro';

/**
 * Opens "Know when it matters" once — no longer on first arrival in the tabs, where it stacked on top of onboarding
 * (first five minutes, 2026-12-22), but the first time the person saves a trip or adds a booking (usePushIntroStore),
 * when notifications start being useful. Only to accounts iOS hasn't asked yet.
 */
export function usePushIntro() {
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const isInitialized = useAuthStore((s) => s.isInitialized);
  const navigationState = useRootNavigationState();
  const moment = usePushIntroStore((s) => s.moment);

  useEffect(() => {
    if (!uid || !isInitialized || !navigationState?.key || !moment) return;
    let cancelled = false;
    // A beat after the trip opens or the booking saves, so it doesn't race that navigation.
    const timer = setTimeout(async () => {
      usePushIntroStore.getState().clear();
      const state = await pushIntroState(uid).catch(() => null);
      if (!cancelled && state && pushIntroMoment({ moment, ...state })) router.push('/notification-intro' as Href);
    }, 1500);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [uid, isInitialized, navigationState?.key, moment]);
}
