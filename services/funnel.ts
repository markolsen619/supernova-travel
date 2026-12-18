import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '@/services/firebase';

/** Funnel steps only the phone can see (spec 2026-12-17). Fire-and-forget; once per account per step on this phone. */
const sentKey = (uid: string, step: string) => `funnelSent:${uid}:${step}`;

function signInMethod(): 'password' | 'google' | 'apple' | 'unknown' {
  const p = auth.currentUser?.providerData?.[0]?.providerId;
  return p === 'password' ? 'password' : p === 'google.com' ? 'google' : p === 'apple.com' ? 'apple' : 'unknown';
}

export function recordFunnelStep(uid: string | null | undefined, step: 'signed_up_meta' | 'tabs' | 'paywall', extra?: { from?: 'screen' | 'hosted' }): void {
  if (!uid) return;
  void (async () => {
    try {
      if (await AsyncStorage.getItem(sentKey(uid, step))) return;
      const data = step === 'tabs' || step === 'signed_up_meta'
        ? { step, platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'unknown', method: signInMethod() }
        : { step, from: extra?.from ?? 'screen' };
      await httpsCallable(functions, 'funnelStep')(data);
      await AsyncStorage.setItem(sentKey(uid, step), '1');
    } catch {
      // Quiet: the next time this step happens, it tries again.
    }
  })();
}
