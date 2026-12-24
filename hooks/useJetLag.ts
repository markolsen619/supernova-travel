import { useEffect, useMemo, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { homeZone, jetLagPlan, type JetLagPlan, type JetLagTrip } from '@/utils/jetLag';
import { tripSpan } from '@/utils/homeState';
import type { TripBooking } from '@/utils/bookingDays';

const homeKey = (tripId: string) => `jetLagHome:${tripId}`;

/**
 * The jet lag card for a trip, or null (spec 2026-12-23). The home zone is remembered on this phone before the trip
 * starts: the phone changes zone on landing, and without it the card would go exactly when it's needed.
 */
export function useJetLag(trip: (JetLagTrip & { id: string }) | null, bookings: TripBooking[], today: string, isMember: boolean): JetLagPlan | null {
  const tripId = isMember ? trip?.id ?? null : null;
  const [kept, setKept] = useState<{ tripId: string; zone: string | null } | null>(null);
  useEffect(() => {
    if (!tripId) return;
    let live = true;
    AsyncStorage.getItem(homeKey(tripId)).catch(() => null).then((zone) => { if (live) setKept({ tripId, zone }); });
    return () => { live = false; };
  }, [tripId]);

  const start = trip ? tripSpan(trip).start : null;
  const home = useMemo(() => {
    if (!tripId || !start || kept?.tripId !== tripId) return null;
    return homeZone({ bookings, start, today, remembered: kept.zone, phone: Intl.DateTimeFormat().resolvedOptions().timeZone ?? null });
  }, [tripId, start, kept, bookings, today]);

  const remember = home?.remember ?? null;
  useEffect(() => {
    if (!tripId || !remember) return;
    setKept({ tripId, zone: remember });
    AsyncStorage.setItem(homeKey(tripId), remember).catch(() => {});
  }, [tripId, remember]);

  return useMemo(() => (trip && home ? jetLagPlan(trip, home.zone, today, isMember) : null), [trip, home, today, isMember]);
}
