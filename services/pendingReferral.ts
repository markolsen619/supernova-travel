import AsyncStorage from '@react-native-async-storage/async-storage';

/** A referral code waiting for the account (spec 2026-12-22). Storage only — no Firebase, so services/pendingInvite
 *  can save one from the same install-referrer / clipboard read. */
const KEY = 'pendingReferral';

export async function savePendingReferral(code: string): Promise<void> {
  try { await AsyncStorage.setItem(KEY, code); } catch { /* best effort */ }
}
export async function readPendingReferral(): Promise<string | null> {
  try { return await AsyncStorage.getItem(KEY); } catch { return null; }
}
export async function clearPendingReferral(): Promise<void> {
  try { await AsyncStorage.removeItem(KEY); } catch { /* best effort */ }
}
