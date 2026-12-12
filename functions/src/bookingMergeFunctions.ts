// functions/src/bookingMergeFunctions.ts
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { combineBookings } from './bookingMerge';

const db = admin.firestore();
const COLS = { boarding_pass: 'boarding_passes', reservation: 'reservations' } as const;

/**
 * Merge two of the caller's bookings (spec "Merge"): the kept one takes the other's blanks, trip link and history; the
 * other is deleted — its shared copy, itinerary stop and calendar entry go with it through the existing delete triggers.
 */
export const mergeBookings = onCall({ region: 'us-central1' }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError('unauthenticated', 'Sign in first.');
  const { kind, keepId, dropId } = (request.data ?? {}) as { kind?: string; keepId?: string; dropId?: string };
  const col = kind === 'boarding_pass' || kind === 'reservation' ? COLS[kind] : null;
  if (!col || typeof keepId !== 'string' || typeof dropId !== 'string' || keepId === dropId) throw new HttpsError('invalid-argument', 'Bad merge.');
  const keepRef = db.doc(`${col}/${keepId}`);
  const dropRef = db.doc(`${col}/${dropId}`);
  await db.runTransaction(async (tx) => {
    const [k, d] = await Promise.all([tx.get(keepRef), tx.get(dropRef)]);
    if (!k.exists || !d.exists) throw new HttpsError('not-found', 'One of those bookings is gone.');
    if (k.get('ownerUid') !== uid || d.get('ownerUid') !== uid) throw new HttpsError('permission-denied', 'Not your booking.');
    tx.update(keepRef, combineBookings(col, k.data()!, d.data()!));
    tx.delete(dropRef);
  });
  return { keptId: keepId };
});
