import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase';
import { clearPendingReferral, readPendingReferral } from '@/services/pendingReferral';

export { savePendingReferral } from '@/services/pendingReferral';

/** The one referral claim after sign-up (spec 2026-12-22). Never throws. The waiting code lives in services/pendingReferral. */
const checkedKey = (uid: string) => `referralChecked:${uid}`;

type ClaimResult = { status: string; inviterFirstName?: string; endsAtMs?: number };

/** One claim at a time per account: a second caller (launch and foreground together) waits for the same answer. */
const claims = new Map<string, Promise<ClaimResult | null>>();

export function claimPendingReferral(uid: string): Promise<ClaimResult | null> {
  const running = claims.get(uid);
  if (running) return running;
  const claim = claimOnce(uid).finally(() => claims.delete(uid));
  claims.set(uid, claim);
  return claim;
}

async function claimOnce(uid: string): Promise<ClaimResult | null> {
  try {
    if (await AsyncStorage.getItem(checkedKey(uid))) return null;
    const code = await readPendingReferral();
    if (!code) return null;
    const res = await httpsCallable<{ code: string }, ClaimResult>(functions, 'claimReferral')({ code });
    // Final answers end it; 'granted' too. A failed call (offline, grant failed) is tried next launch.
    await AsyncStorage.setItem(checkedKey(uid), res.data.status);
    await clearPendingReferral();
    return res.data;
  } catch {
    return null;
  }
}
