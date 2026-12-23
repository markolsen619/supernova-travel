import { suggestUsernames } from '@/utils/usernameSuggest';
import { signUpErrorMessage } from '@/utils/signUpErrors';
import { pushIntroMoment } from '@/utils/pushIntro';
import { showYearCardOnHome } from '@/utils/yearInTravel';
// services/usernames.ts USERNAME_PATTERN (that module loads Firebase, so it isn't imported here).
const USERNAME_PATTERN = /^[a-z0-9_.]{3,20}$/;

describe('suggestUsernames (first five minutes: the username fills itself in)', () => {
  it('builds valid candidates from the full name, the plain one first', () => {
    const s = suggestUsernames('Audit Tester');
    expect(s[0]).toBe('audit.tester');
    expect(s.slice(1, 3)).toEqual(['audit.tester2', 'audit.tester3']);
    s.forEach((u) => expect(u).toMatch(USERNAME_PATTERN));
  });
  it('folds accents and drops anything not allowed', () => {
    expect(suggestUsernames('Jakub Czerwiński')[0]).toBe('jakub.czerwinski');
    expect(suggestUsernames("Mary-Kate O'Neil")[0]).toBe('marykate.oneil');
  });
  it('stays within 20 characters, numbers included', () => {
    suggestUsernames('Bartholomew Montgomery-Fitzgerald').forEach((u) => expect(u.length).toBeLessThanOrEqual(20));
  });
  it('nothing usable → no suggestions', () => {
    expect(suggestUsernames('  ')).toEqual([]);
    expect(suggestUsernames('李')).toEqual([]);
    expect(suggestUsernames('Al')).toEqual(['al.traveler', 'al.traveler2', 'al.traveler3']);
  });
});

describe('signUpErrorMessage (first five minutes: say what went wrong)', () => {
  it('names the problem', () => {
    expect(signUpErrorMessage('auth/email-already-in-use')).toBe('An account with this email already exists.');
    expect(signUpErrorMessage('auth/invalid-email')).toBe('That email address doesn’t look right.');
    expect(signUpErrorMessage('auth/weak-password')).toBe('Choose a stronger password: at least 8 characters.');
    expect(signUpErrorMessage('auth/network-request-failed')).toBe('You’re offline. Check your connection and try again.');
    expect(signUpErrorMessage('auth/too-many-requests')).toBe('Too many attempts. Wait a minute and try again.');
    expect(signUpErrorMessage('auth/something-else')).toBe('Sign up failed. Try again in a moment.');
    expect(signUpErrorMessage(undefined)).toBe('Sign up failed. Try again in a moment.');
  });
});

describe('pushIntroMoment (first five minutes: ask when notifications start to matter)', () => {
  it('shows on the first trip saved or first booking added, never on first arrival', () => {
    expect(pushIntroMoment({ moment: 'first_tabs', permission: 'undetermined', introShown: false })).toBe(false);
    expect(pushIntroMoment({ moment: 'trip_saved', permission: 'undetermined', introShown: false })).toBe(true);
    expect(pushIntroMoment({ moment: 'booking_added', permission: 'undetermined', introShown: false })).toBe(true);
  });
  it('only once, and only to people iOS hasn’t asked', () => {
    expect(pushIntroMoment({ moment: 'trip_saved', permission: 'undetermined', introShown: true })).toBe(false);
    expect(pushIntroMoment({ moment: 'trip_saved', permission: 'granted', introShown: false })).toBe(false);
    expect(pushIntroMoment({ moment: 'booking_added', permission: 'denied', introShown: false })).toBe(false);
  });
});

describe('showYearCardOnHome (first five minutes: one "plan a trip" card, not two)', () => {
  const dec = new Date(2026, 11, 22);
  it('in December only once the person has a trip', () => {
    expect(showYearCardOnHome(dec, false)).toBeNull();
    expect(showYearCardOnHome(dec, true)).toBe(2026);
    expect(showYearCardOnHome(new Date(2026, 6, 1), true)).toBeNull();
  });
});

import { onboardingSlides } from '@/utils/onboardingShowcase';

describe('onboardingSlides (first five minutes: four slides, then people to follow when there are any)', () => {
  it('AI itinerary, flyover, wallet, Pro', () => {
    expect(onboardingSlides(false)).toEqual(['itinerary', 'flyover', 'wallet', 'pro']);
    expect(onboardingSlides(true)).toEqual(['itinerary', 'flyover', 'wallet', 'pro', 'follow']);
  });
});
