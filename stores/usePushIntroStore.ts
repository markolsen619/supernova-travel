import { create } from 'zustand';
import type { PushIntroMoment } from '@/utils/pushIntro';

/**
 * The moment that may open "Know when it matters" (first five minutes, 2026-12-22): set when the first trip is saved
 * (services/openCreatedTrip) or a booking is added (hooks/useBookingMatch); hooks/usePushIntro watches it and shows the
 * screen once, if iOS hasn't asked yet (utils/pushIntro pushIntroMoment).
 */
interface PushIntroState {
  moment: PushIntroMoment | null;
  request: (moment: Exclude<PushIntroMoment, 'first_tabs'>) => void;
  clear: () => void;
}

export const usePushIntroStore = create<PushIntroState>((set) => ({
  moment: null,
  request: (moment) => set({ moment }),
  clear: () => set({ moment: null }),
}));
