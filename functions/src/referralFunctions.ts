/**
 * Referral program wiring (spec 2026-12-22): getReferralCode creates your link, claimReferral gives a new friend 30
 * days of promotional Pro and records who invited them, rewardReferrer (from onTripCreatedFunnel) pays the sharer when
 * that friend's first trip is created — a month if they don't pay, the Ambassador badge if they do.
 */
import * as functions from 'firebase-functions/v2';
import * as admin from 'firebase-admin';
import { PRO_ENTITLEMENT_ID, type RevenueCatSubscriber, tierFromSubscriber } from './tierEvents';
import {
  canClaim, firstNameOf, isReferralCode, newReferralCode, nextEarned, proKind, referralUrl, rewardFor, secureRandom, shouldReward,
  stackedEndMs, REFERRAL_MONTH_MS, REFERRAL_YEARLY_CAP,
} from './referrals';
import { isBlockedBetween } from './moderationEvents';
import { notifyUser } from './notify';
import { stampFunnel } from './funnelFunctions';

const SECRET_API_KEY = process.env.REVENUECAT_SECRET_API_KEY ?? '';
const db = () => admin.firestore();

function rc(uid: string, path = '', init: RequestInit = {}): Promise<RevenueCatSubscriber> {
  return fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(uid)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${SECRET_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
  }).then(async (res) => {
    if (!res.ok) throw new Error(`RevenueCat ${path || 'lookup'} failed with HTTP ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { subscriber?: RevenueCatSubscriber };
    return body.subscriber ?? {};
  });
}

async function grantPromo(uid: string, endMs: number): Promise<void> {
  await rc(uid, `/entitlements/${PRO_ENTITLEMENT_ID}/promotional`, { method: 'POST', body: JSON.stringify({ end_time_ms: endMs }) });
  // Mirror the tier like claimAndroidGift, so server limits see Pro at once.
  const readAtMs = Date.now();
  const tier = tierFromSubscriber(await rc(uid).catch(() => ({})), readAtMs);
  await db().doc(`users/${uid}`).update({
    tier: tier === 'free' ? 'pro' : tier,
    tierEventTimestampMs: readAtMs,
    tierEventId: `referral:${readAtMs}`,
    tierUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }).catch(() => undefined);
}

export const getReferralCode = functions.https.onCall({ region: 'us-central1', invoker: 'public' }, async (req) => {
  if (!req.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first');
  const uid = req.auth.uid;
  const privRef = db().doc(`users/${uid}/private/referral`);
  let priv = (await privRef.get()).data() ?? {};
  if (!isReferralCode(priv.code)) {
    for (let attempt = 0; attempt < 5 && !isReferralCode(priv.code); attempt++) {
      const code = newReferralCode(secureRandom);
      await db().runTransaction(async (tx) => {
        const [codeSnap, mine] = await Promise.all([tx.get(db().doc(`referralCodes/${code}`)), tx.get(privRef)]);
        if (isReferralCode(mine.data()?.code)) { priv = mine.data()!; return; }
        if (codeSnap.exists) return; // collision: try another
        tx.set(db().doc(`referralCodes/${code}`), { uid, createdAt: admin.firestore.FieldValue.serverTimestamp() });
        tx.set(privRef, { code, joined: 0, earnedMonths: 0 }, { merge: true });
        priv = { ...(mine.data() ?? {}), code, joined: 0, earnedMonths: 0 };
      });
    }
    if (!isReferralCode(priv.code)) throw new functions.https.HttpsError('unavailable', "Couldn't make your link. Try again");
  }
  const user = (await db().doc(`users/${uid}`).get()).data() ?? {};
  const earned = priv.earnedThisYear as { year: number; count: number } | undefined;
  const nowYear = new Date().getUTCFullYear();
  return {
    code: priv.code as string, url: referralUrl(priv.code as string),
    joined: Number(priv.joined ?? 0), earnedMonths: Number(priv.earnedMonths ?? 0),
    earnedThisYear: earned && earned.year === nowYear ? earned.count : 0,
    capped: !!earned && earned.year === nowYear && earned.count >= REFERRAL_YEARLY_CAP,
    ambassador: user.ambassador === true,
  };
});

export const claimReferral = functions.https.onCall({ region: 'us-central1', invoker: 'public' }, async (req) => {
  if (!req.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first');
  if (!SECRET_API_KEY) throw new functions.https.HttpsError('failed-precondition', 'Not configured');
  const uid = req.auth.uid;
  const code = (req.data as { code?: unknown })?.code;
  if (!isReferralCode(code)) return { status: 'invalid' as const };
  const codeSnap = await db().doc(`referralCodes/${code}`).get();
  const referrerUid = (codeSnap.data()?.uid as string | undefined) ?? null;
  const authUser = await admin.auth().getUser(uid);
  const accountAgeMs = Date.now() - Date.parse(authUser.metadata.creationTime);
  const refRef = db().doc(`referrals/${uid}`);
  const existing = (await refRef.get()).data();
  const blocked = referrerUid ? await isBlockedBetween(uid, referrerUid).catch(() => false) : false;
  const inviter = referrerUid ? (await db().doc(`users/${referrerUid}`).get()).data() ?? {} : {};
  const inviterFirstName = firstNameOf(inviter.fullName ?? inviter.displayName);

  // A claim already recorded (by this code) whose month never arrived: retry the month (idempotent).
  if (existing && existing.referrerUid === referrerUid && !existing.friendGrantedAt) {
    // fall through to the grant below
  } else {
    const decision = canClaim({ accountAgeMs, alreadyClaimed: !!existing, selfUid: uid, referrerUid, blocked });
    if (decision !== 'ok') return { status: decision === 'already' && existing?.referrerUid === referrerUid ? 'already' as const : decision };
    await db().runTransaction(async (tx) => {
      const [mine, priv] = await Promise.all([tx.get(refRef), tx.get(db().doc(`users/${referrerUid}/private/referral`))]);
      if (mine.exists) return;
      tx.set(refRef, { referrerUid, code, joinedAt: admin.firestore.FieldValue.serverTimestamp(), firstTripAt: null, rewardedAt: null, reward: null, friendGrantedAt: null });
      tx.set(db().doc(`users/${referrerUid}/private/referral`), { joined: Number(priv.data()?.joined ?? 0) + 1 }, { merge: true });
    });
    await stampFunnel(uid, { referredAt: Date.now() });
  }

  const subscriber = await rc(uid).catch(() => null);
  if (subscriber && tierFromSubscriber(subscriber, Date.now()) !== 'free') {
    await refRef.update({ friendGrantedAt: 'has_pro' }).catch(() => undefined);
    return { status: 'has_pro' as const, inviterFirstName };
  }
  const endsAtMs = Date.now() + REFERRAL_MONTH_MS;
  try {
    await grantPromo(uid, endsAtMs);
  } catch (error) {
    functions.logger.error('[claimReferral] grant failed', { uid, error: String(error).slice(0, 160) });
    throw new functions.https.HttpsError('unavailable', "Couldn't add your month yet. It'll try again next time");
  }
  await refRef.update({ friendGrantedAt: Date.now() });
  return { status: 'granted' as const, inviterFirstName, endsAtMs };
});

export async function rewardReferrer(friendUid: string, trip: Record<string, unknown>): Promise<void> {
  try {
    const refRef = db().doc(`referrals/${friendUid}`);
    const ref = (await refRef.get()).data();
    if (!shouldReward(ref, trip)) return;
    const referrerUid = ref!.referrerUid as string;
    const privRef = db().doc(`users/${referrerUid}/private/referral`);
    const sub = await rc(referrerUid).catch(() => null);
    const kind = proKind(sub, Date.now());
    const nowYear = new Date().getUTCFullYear();
    // Claim the reward in a transaction so two trips created at once can't pay twice.
    const reward = await db().runTransaction(async (tx) => {
      const [r, p] = await Promise.all([tx.get(refRef), tx.get(privRef)]);
      if (!shouldReward(r.data(), trip)) return null;
      const earned = (p.data()?.earnedThisYear as { year: number; count: number } | undefined) ?? null;
      const decided = rewardFor({ paid: kind.paid, earnedThisYear: earned, nowYear });
      tx.update(refRef, { firstTripAt: Date.now(), rewardedAt: Date.now(), reward: decided });
      if (decided === 'month') {
        tx.set(privRef, { earnedMonths: Number(p.data()?.earnedMonths ?? 0) + 1, earnedThisYear: nextEarned(earned, nowYear) }, { merge: true });
      }
      if (decided === 'ambassador') tx.update(db().doc(`users/${referrerUid}`), { ambassador: true });
      return decided;
    });
    if (!reward) return;
    if (reward === 'month') {
      await grantPromo(referrerUid, stackedEndMs(kind.promoEndMs, Date.now())).catch((error) =>
        functions.logger.error('[rewardReferrer] grant failed', { referrerUid, error: String(error).slice(0, 160) }));
    }
    const friend = (await db().doc(`users/${friendUid}`).get()).data() ?? {};
    const friendFirst = firstNameOf(friend.fullName ?? friend.displayName);
    const body = reward === 'month' ? 'You earned a month of Pro.' : reward === 'ambassador' ? 'Thanks for spreading the word.' : 'Thanks for spreading the word.';
    const title = `${friendFirst} made their first trip`;
    await notifyUser(referrerUid, {
      notification: { type: 'referral_reward', profileUid: referrerUid, title, body },
      push: { title, body },
    });
  } catch (error) {
    functions.logger.warn('[rewardReferrer] failed', { friendUid, error: String(error).slice(0, 160) });
  }
}
