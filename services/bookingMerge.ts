// services/bookingMerge.ts
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase';

/** Keep one booking and fold the other into it (functions/src/bookingMergeFunctions.ts). Keeps the one with more filled in. */
export async function mergeBookings(kind: 'boarding_pass' | 'reservation', keepId: string, dropId: string): Promise<void> {
  await httpsCallable(functions, 'mergeBookings')({ kind, keepId, dropId });
}
