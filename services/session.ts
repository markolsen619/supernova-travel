import { User } from 'firebase/auth';
import { doc, getDoc, updateDoc } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { db } from '@/services/firebase';
import { loadModerationState } from '@/services/moderation';
import { registerPushTokenIfGranted } from '@/services/push';
import { useAiConsentStore } from '@/stores/useAiConsentStore';
import { configureRevenueCat } from '@/services/revenuecat';
import { useAuthStore } from '@/stores/useAuthStore';
import { useUserStore } from '@/stores/useUserStore';
import { useModerationStore } from '@/stores/useModerationStore';
import { snapshotKey, parseSnapshot, type SessionSnapshot } from '@/utils/sessionSnapshot';
import { recordFunnelStep } from '@/services/funnel';

// Pre-namespacing (per-uid) onboarding flag. Never write this key again —
// it survives only as a one-time migration source inside hydrateSession.
const LEGACY_ONBOARDING_KEY = 'onboarding_complete';

/**
 * Pure resolution of whether a user has completed onboarding, given their
 * Firestore user doc data and whether the legacy per-device AsyncStorage flag
 * was present on this device. `hasSeenOnboarding` is the field name reused
 * from an earlier version of this app — two of three pre-existing user docs
 * already carry it, so renaming it would silently re-onboard them. Strict
 * `=== true` because a legacy-shape doc could hold anything (or nothing) in
 * that slot, never a guaranteed boolean.
 */
export function resolveHasSeenOnboarding(
  data: Record<string, unknown>,
  legacyFlagPresent: boolean,
): boolean {
  if (data.hasSeenOnboarding === true) return true;
  if (legacyFlagPresent) return true;
  return false;
}

/**
 * Everything that must happen once a signed-in user's profile document is
 * known to exist. Called from two places that CANNOT be collapsed into one:
 * the auth listener (on sign-in) and complete-profile (right after it writes
 * the document, because a Firestore write does not re-fire onAuthStateChanged).
 *
 * @returns whether the profile document exists, and whether the user has
 * completed onboarding — the auth listener routes on both.
 */
export async function hydrateSession(
  firebaseUser: User,
): Promise<{ hasProfile: boolean; hasSeenOnboarding: boolean }> {
  const userRef = doc(db, 'users', firebaseUser.uid);
  const snap = await getDoc(userRef);
  const data = snap.exists() ? snap.data() : null;

  // Tier state and the purchase SDK bind to ANY signed-in uid, document or
  // not. This block sits above the early return deliberately.
  //
  // Email sign-up is why. createUserWithEmailAndPassword fires
  // onAuthStateChanged BEFORE createUserProfile writes users/{uid}, so the
  // first hydrateSession here sees no document — and sign-up.tsx then routes
  // to onboarding without ever calling hydrateSession again (only
  // complete-profile, on the OAuth path, does that). While
  // configureRevenueCat() lived below the return, the SDK kept whatever
  // appUserID it already held, which after a sign-out is an anonymous one
  // (logOutRevenueCat calls Purchases.logOut()). A purchase made in that
  // session then reached syncTier with no uid to map it onto: the user was
  // charged and stayed on the free tier. Do not move this below the return.
  const serverTier = data?.tier ?? 'free';
  useAuthStore.getState().setTier(serverTier);
  // Set before configureRevenueCat(), so the SDK's first CustomerInfo is
  // compared against this user's tier rather than the previous account's.
  useAuthStore.getState().setServerTier(serverTier);
  configureRevenueCat(firebaseUser.uid);

  if (!data) return { hasProfile: false, hasSeenOnboarding: false };
  // Funnel (spec 2026-12-17): platform and sign-in method as soon as a profile exists (final review I3).
  recordFunnelStep(firebaseUser.uid, 'signed_up_meta');

  useAiConsentStore.getState().setVersion(
    typeof data.aiConsentVersion === 'number' ? data.aiConsentVersion : null,
  );
  // Hydrate the cached profile — EditProfileSheet, post authoring,
  // and the profile header all read from this store.
  useUserStore.getState().setProfile({
    uid: firebaseUser.uid,
    // fullName is the current field; displayName is the pre-rename
    // name still on file for accounts that haven't been re-saved.
    fullName: data.fullName ?? data.displayName ?? firebaseUser.displayName ?? '',
    username: data.username ?? '',
    avatarUrl: data.avatarUrl ?? null,
    bio: data.bio ?? '',
    location: data.location ?? '',
    followersCount: data.followersCount ?? 0,
    followingCount: data.followingCount ?? 0,
    createdAt: data.createdAt?.toDate?.()?.toISOString() ?? new Date().toISOString(),
    ...(data.ambassador === true ? { ambassador: true } : {}),
    settings: {
      privacy: data.settings?.privacy === 'private' ? 'private' : 'public',
      // Friends' globes: on unless turned off (Settings → Privacy).
      ...(data.settings?.showOnGlobe === false ? { showOnGlobe: false } : {}),
    },
  });
  // Non-prompting on purpose: the permission ask now happens at a moment
  // that explains itself (services/push.ts), not cold during onboarding.
  registerPushTokenIfGranted(firebaseUser.uid);
  // Saved once moderation has loaded, so an offline launch hides the same people (offline spec §2).
  loadModerationState(firebaseUser.uid).finally(() => {
    saveSessionSnapshot(firebaseUser.uid, resolveHasSeenOnboarding(data, false));
  });

  let legacyFlagPresent = false;
  if (!('hasSeenOnboarding' in data)) {
    // One-time migration off the old bare, un-namespaced AsyncStorage key.
    // Read it once; if this device previously completed onboarding under
    // the old per-device scheme, carry that forward onto the Firestore doc
    // so it survives sign-out/sign-in and device changes going forward.
    const legacyValue = await AsyncStorage.getItem(LEGACY_ONBOARDING_KEY);
    legacyFlagPresent = Boolean(legacyValue);
    if (legacyFlagPresent) {
      // Fire-and-forget on purpose: awaiting either of these would add
      // latency to every cold-start routing decision and introduce a new
      // failure mode into the auth path. See app/_layout.tsx's try/finally.
      updateDoc(userRef, { hasSeenOnboarding: true }).catch((error) => {
        // Logged, not silent: a failure here means the migration never lands
        // and this device keeps re-reading the legacy key every launch.
        console.warn('[session] onboarding migration write failed:', error);
      });
      AsyncStorage.removeItem(LEGACY_ONBOARDING_KEY).catch((error) => {
        console.warn('[session] failed to clear the legacy onboarding key:', error);
      });
    }
  }

  return {
    hasProfile: true,
    hasSeenOnboarding: resolveHasSeenOnboarding(data, legacyFlagPresent),
  };
}

/**
 * Offline trips (spec 2026-10-19 §2): what the app needs to open signed in without signal. Saved after each
 * successful hydrateSession; the onboarding flag ignores the legacy key on purpose — by the next launch the
 * migration has written hasSeenOnboarding to the document.
 */
export async function saveSessionSnapshot(uid: string, hasSeenOnboarding: boolean): Promise<void> {
  // Best-effort and fire-and-forget: a failure here must never surface as an unhandled rejection.
  try {
    const profile = useUserStore.getState().profile;
    if (!profile) return;
    const { blockedUids, hiddenKeys } = useModerationStore.getState();
    const snap: SessionSnapshot = {
      v: 1,
      uid,
      profile: profile as unknown as Record<string, unknown>,
      tier: useAuthStore.getState().serverTier ?? 'free',
      hasSeenOnboarding,
      aiConsentVersion: useAiConsentStore.getState().version ?? null,
      blockedUids,
      hiddenKeys,
      savedAt: Date.now(),
    };
    await AsyncStorage.setItem(snapshotKey(uid), JSON.stringify(snap));
  } catch (e) {
    console.warn('[session] snapshot save failed:', e);
  }
}

/** The saved snapshot for this uid, or null. */
export async function loadSessionSnapshot(uid: string): Promise<SessionSnapshot | null> {
  return parseSnapshot(await AsyncStorage.getItem(snapshotKey(uid)).catch(() => null), uid);
}

/** Fills the stores from a saved snapshot (checked with canUseSnapshot first). */
export function restoreFromSnapshot(snap: SessionSnapshot): { hasSeenOnboarding: boolean } {
  useAuthStore.getState().setTier(snap.tier);
  useAuthStore.getState().setServerTier(snap.tier);
  useAiConsentStore.getState().setVersion(snap.aiConsentVersion);
  useUserStore.getState().setProfile(snap.profile as never);
  useModerationStore.getState().setAll({ blockedUids: snap.blockedUids, hiddenKeys: snap.hiddenKeys });
  return { hasSeenOnboarding: snap.hasSeenOnboarding };
}

/** Sign-out: every saved snapshot on this phone goes (the uid is already gone by then). */
export async function clearSessionSnapshots(): Promise<void> {
  const keys = (await AsyncStorage.getAllKeys().catch(() => [] as readonly string[])).filter((k) => k.startsWith('sessionSnapshot:'));
  if (keys.length) await AsyncStorage.multiRemove(keys).catch(() => undefined);
}
