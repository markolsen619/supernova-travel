import { parseReferralCode, parseInstallReferrerAll, referralCounterLine, shouldShowReferralCard, REFERRAL_SHARE_MESSAGE } from '@/utils/referral';
import { parseInstallReferrer } from '@/utils/inviteLinks';

describe('parseReferralCode', () => {
  it('reads /r/ links on either host and bare codes', () => {
    expect(parseReferralCode('https://supernovatravel.xyz/r/abcdefgh')).toBe('abcdefgh');
    expect(parseReferralCode('Join me: https://supernova-a2125.web.app/r/abcdefgh?x=1')).toBe('abcdefgh');
    expect(parseReferralCode('abcdefgh')).toBe('abcdefgh');
  });
  it('ignores trip invites and junk', () => {
    expect(parseReferralCode('https://supernova-a2125.web.app/join/abcdefghijklmnop')).toBeNull();
    expect(parseReferralCode('abcd')).toBeNull();
    expect(parseReferralCode(null)).toBeNull();
  });
});

describe('install referrer', () => {
  it('parseInstallReferrer keeps invite and ref', () => {
    expect(parseInstallReferrerAll('ref%3Dabcdefgh')).toEqual({ invite: null, referral: 'abcdefgh' });
    expect(parseInstallReferrerAll('utm_source=google-play&ref=abcdefgh')).toEqual({ invite: null, referral: 'abcdefgh' });
    const invite = 'abcdefghjkmnpqrs';
    expect(parseInstallReferrer(`invite=${invite}`)).toBe(invite);
    expect(parseInstallReferrerAll(`invite=${invite}`).referral).toBeNull();
  });
});

describe('copy and card', () => {
  it('counter line for free and Ambassador members', () => {
    expect(referralCounterLine({ joined: 0, earnedMonths: 0, ambassador: false })).toBe('No friends yet');
    expect(referralCounterLine({ joined: 3, earnedMonths: 2, ambassador: false })).toBe('3 friends joined · 2 free months earned');
    expect(referralCounterLine({ joined: 1, earnedMonths: 1, ambassador: false })).toBe('1 friend joined · 1 free month earned');
    expect(referralCounterLine({ joined: 3, earnedMonths: 0, ambassador: true })).toBe('3 friends joined · Supernova Ambassador');
  });
  it('the card shows once, on the owner’s first trip', () => {
    expect(shouldShowReferralCard({ isOwner: true, ownTripCount: 1, dismissed: false })).toBe(true);
    expect(shouldShowReferralCard({ isOwner: true, ownTripCount: 2, dismissed: false })).toBe(false);
    expect(shouldShowReferralCard({ isOwner: false, ownTripCount: 1, dismissed: false })).toBe(false);
    expect(shouldShowReferralCard({ isOwner: true, ownTripCount: 1, dismissed: true })).toBe(false);
  });
  it('share message', () => {
    expect(REFERRAL_SHARE_MESSAGE('https://supernovatravel.xyz/r/abcdefgh')).toBe('I plan my trips with Supernova. Join with my link and get a month of Pro free: https://supernovatravel.xyz/r/abcdefgh');
  });
});

import { pitchIsPaid, inviteScreenState } from '@/utils/referral';

describe('final review fixes (app)', () => {
  it('pitchIsPaid: the server decides; a free month (tier pro) still gets the month pitch', () => {
    expect(pitchIsPaid({ serverPaid: false, ambassador: false })).toBe(false);
    expect(pitchIsPaid({ serverPaid: true, ambassador: false })).toBe(true);
    // RevenueCat unreadable: only the badge proves paying.
    expect(pitchIsPaid({ serverPaid: null, ambassador: true })).toBe(true);
    expect(pitchIsPaid({ serverPaid: null, ambassador: false })).toBe(false);
    expect(pitchIsPaid({ serverPaid: undefined, ambassador: false })).toBe(false);
  });
  it('inviteScreenState: a failed load says so instead of loading forever', () => {
    expect(inviteScreenState({ isLoading: true, isError: false, hasData: false })).toBe('loading');
    expect(inviteScreenState({ isLoading: false, isError: true, hasData: false })).toBe('error');
    expect(inviteScreenState({ isLoading: false, isError: false, hasData: true })).toBe('ready');
    expect(inviteScreenState({ isLoading: false, isError: true, hasData: true })).toBe('ready');
  });
});
