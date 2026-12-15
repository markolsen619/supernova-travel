import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useQueryClient } from '@tanstack/react-query';
import { Linking } from 'react-native';
import { useAuthStore } from '@/stores/useAuthStore';
import { useProGate } from '@/hooks/useProGate';
import { useAiConsentGate } from '@/components/ai/useAiConsentGate';
import { askCalendarPermission, calendarPermission, runFind, scanCalendar, AUTO_KEY } from '@/services/calendarBookings';
import { findSummary, shouldTurnOnAuto } from '@/utils/calendarBookings';

/** Find my bookings: permission → (free: count + paywall) → AI consent → run → summary. One flow for every entry point. */
export function useFindBookings() {
  const uid = useAuthStore((s) => s.user?.uid ?? '');
  const { isPro, openPaywall } = useProGate();
  const { requireConsent, consentSheet } = useAiConsentGate();
  const queryClient = useQueryClient();
  const [state, setState] = useState<'idle' | 'asking' | 'running' | 'done' | 'error'>('idle');
  const [summary, setSummary] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [freeCount, setFreeCount] = useState<number | null>(null);
  const [auto, setAutoState] = useState(false);

  useEffect(() => {
    if (!uid) return;
    AsyncStorage.getItem(AUTO_KEY(uid)).then((v) => setAutoState(v === '1')).catch(() => {});
  }, [uid]);

  const setAuto = useCallback((on: boolean) => {
    setAutoState(on);
    AsyncStorage.setItem(AUTO_KEY(uid), on ? '1' : '0').catch(() => {});
  }, [uid]);

  const start = useCallback(async () => {
    if (!uid) return;
    setError(null);
    setState('asking');
    const perm = await calendarPermission().catch(() => 'denied' as const);
    if (perm === 'denied') { setState('error'); setError('Calendar access is off. Turn it on in Settings to find your bookings.'); Linking.openSettings().catch(() => {}); return; }
    if (perm === 'undetermined' && !(await askCalendarPermission().catch(() => false))) { setState('idle'); return; }
    if (!isPro) {
      // Free: the phone's own count, no AI call (spec), then the paywall.
      const { travelCount } = await scanCalendar(uid).catch(() => ({ travelCount: 0 }));
      setFreeCount(travelCount);
      setState('idle');
      openPaywall();
      return;
    }
    requireConsent('calendar', async () => {
      setState('running');
      try {
        const r = await runFind(uid);
        setSummary(findSummary(r));
        setState('done');
        // First success turns the daily check on — never again once the person has chosen (final review I7).
        const stored = await AsyncStorage.getItem(AUTO_KEY(uid)).catch(() => '0');
        if (shouldTurnOnAuto(stored)) setAuto(true);
        queryClient.invalidateQueries({ queryKey: ['reservations'] });
        queryClient.invalidateQueries({ queryKey: ['boardingPasses'] });
        queryClient.invalidateQueries({ queryKey: ['tripBookings'] });
      } catch (e) {
        setState('error');
        setError(String((e as { message?: string })?.message ?? '').includes('few times today')
          ? "You've checked your calendar a few times today. Try again tomorrow."
          : "Couldn't read your calendar right now. Try again in a moment.");
      }
    }, () => setState('idle'));
  }, [uid, isPro, openPaywall, requireConsent, queryClient, setAuto]);

  return { state, summary, error, freeCount, start, consentSheet, auto, setAuto };
}
