// functions/src/legModeFunctions.ts
import * as admin from 'firebase-admin';
import { onDocumentWritten } from 'firebase-functions/v2/firestore';
import { cityNights, legBookings, legInputsChanged, legModes, sameModes, tripCities, type LegBooking } from './legModes';
import { tripStartDay } from './bookingStops';

const db = admin.firestore();
const docPath = (tripId: string) => `trips/${tripId}/travel/legModes`;

/**
 * Recompute and store a trip's leg modes (only when they changed). A trip with < 2 cities, or a deleted trip,
 * has no travel doc. Bookings: every member's passes and reservations linked to the trip.
 */
export async function syncLegModes(tripId: string): Promise<'written' | 'unchanged' | 'deleted' | 'skipped'> {
  const ref = db.doc(docPath(tripId));
  const trip = (await db.doc(`trips/${tripId}`).get()).data();
  const cities = trip ? tripCities(trip) : [];
  if (!trip || cities.length < 2) {
    const had = (await ref.get()).exists;
    if (had) await ref.delete();
    return had ? 'deleted' : 'skipped';
  }
  const members = new Set<string>([trip.authorUid, ...((trip.collaborators ?? []) as string[])].filter(Boolean));
  const linked: LegBooking[] = [];
  for (const [kind, col] of [['boarding_pass', 'boarding_passes'], ['reservation', 'reservations']] as const) {
    const snap = await db.collection(col).where('tripId', '==', tripId).get();
    snap.docs.forEach((d) => linked.push({ kind, data: d.data() }));
  }
  const bookings = legBookings(linked, tripId, members);
  const allNumbered = cities.every((c) => typeof c.nights === 'number' && c.nights >= 1);
  const dayCities = allNumbered ? [] : (await db.collection(`trips/${tripId}/days`).orderBy('dayNumber').get())
    .docs.map((d) => (typeof d.get('destinationIndex') === 'number' ? d.get('destinationIndex') : 0));
  const modes = legModes(cities, cityNights(cities, dayCities), tripStartDay(trip), bookings);
  const current = (await ref.get()).data();
  if (sameModes(current?.modes, modes)) return 'unchanged';
  await ref.set({ modes, updatedAtMs: Date.now() });
  return 'written';
}

/** Cities, nights, dates or members changed (or the trip was created / deleted): the legs may have changed. */
export const onTripWrittenLegModes = onDocumentWritten('trips/{tripId}', async (event) => {
  const before = event.data?.before?.data();
  const after = event.data?.after?.data();
  if (!legInputsChanged(before, after)) return;
  await syncLegModes(event.params.tripId);
});
