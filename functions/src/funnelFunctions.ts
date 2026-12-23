/**
 * Funnel wiring (spec 2026-12-17): stampFunnel writes first-time milestones to server-only funnel/{uid} in a
 * transaction; triggers stamp sign-up and first trip; funnelStep takes the two phone-only steps. Never throws into
 * the caller — a funnel failure must never break sign-up, trips, invites or purchases.
 */
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { callableFields, firstTripKind, funnelWrite, type FunnelDoc } from './funnel';
import { rewardReferrer } from './referralFunctions';

const db = () => admin.firestore();

export async function stampFunnel(uid: string, fields: FunnelDoc): Promise<void> {
  try {
    const ref = db().doc(`funnel/${uid}`);
    await db().runTransaction(async (tx) => {
      const [snap, user] = await Promise.all([tx.get(ref), tx.get(db().doc(`users/${uid}`))]);
      const patch = funnelWrite(snap.data() as FunnelDoc | undefined, fields, user.exists);
      if (patch) tx.set(ref, patch, { merge: true });
    });
  } catch (err) {
    console.warn('stampFunnel failed', { uid, err: String(err).slice(0, 160) });
  }
}

// invoker public: a callable first deployed private answers 401 (claimAndroidGift, 2026-10-23) — final review M3.
export const funnelStep = onCall({ region: 'us-central1', invoker: 'public' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first');
  const fields = callableFields(req.data, Date.now());
  if (!fields) throw new HttpsError('invalid-argument', 'Unknown step');
  await stampFunnel(req.auth.uid, fields);
  return { ok: true };
});

export const onUserCreatedFunnel = onDocumentCreated('users/{uid}', async (event) => {
  const data = event.data?.data() ?? {};
  const created = (data.createdAt as admin.firestore.Timestamp | undefined)?.toMillis?.() ?? Date.now();
  await stampFunnel(event.params.uid, { signedUpAt: created });
});

export const onTripCreatedFunnel = onDocumentCreated('trips/{tripId}', async (event) => {
  const trip = event.data?.data() ?? {};
  const uid = typeof trip.authorUid === 'string' ? trip.authorUid : null;
  if (!uid || trip.isEditorial === true) return;
  await stampFunnel(uid, { firstTripAt: Date.now(), firstTripKind: firstTripKind(trip) });
  // Referral program: a referred friend's first trip pays whoever invited them (functions/src/referralFunctions.ts).
  await rewardReferrer(uid, trip);
});
