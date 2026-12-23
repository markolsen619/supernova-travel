import {
  newReferralCode, isReferralCode, referralUrl, canClaim, proKind, rewardFor, stackedEndMs, shouldReward, firstNameOf,
  nextEarned, REFERRAL_ALPHABET, REFERRAL_MONTH_MS, CLAIM_MAX_AGE_MS,
} from '../../functions/src/referrals';

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 11, 22);

describe('codes and links', () => {
  it('8 characters from the unambiguous alphabet', () => {
    let i = 0; const seq = [0, 0.1, 0.5, 0.99, 0.3, 0.7, 0.2, 0.8];
    const code = newReferralCode(() => seq[i++ % seq.length]);
    expect(code).toHaveLength(8);
    [...code].forEach((c) => expect(REFERRAL_ALPHABET).toContain(c));
    expect(REFERRAL_ALPHABET).not.toMatch(/[01lo]/);
    expect(isReferralCode(code)).toBe(true);
    expect(isReferralCode('abc')).toBe(false);
    expect(isReferralCode('abcdefg0')).toBe(false);
    expect(referralUrl('abcdefgh')).toBe('https://supernovatravel.xyz/r/abcdefgh');
  });
});

describe('canClaim', () => {
  const base = { accountAgeMs: DAY, alreadyClaimed: false, selfUid: 'me', referrerUid: 'mark', blocked: false };
  it('a new account with someone else’s code', () => expect(canClaim(base)).toBe('ok'));
  it('refuses every abuse case', () => {
    expect(canClaim({ ...base, accountAgeMs: CLAIM_MAX_AGE_MS + 1 })).toBe('not_new');
    expect(canClaim({ ...base, alreadyClaimed: true })).toBe('already');
    expect(canClaim({ ...base, referrerUid: 'me' })).toBe('invalid');
    expect(canClaim({ ...base, referrerUid: null })).toBe('invalid');
    expect(canClaim({ ...base, blocked: true })).toBe('invalid');
  });
});

describe('proKind', () => {
  const ent = (product: string, expires: string | null) => ({ entitlements: { supernova_pro: { product_identifier: product, expires_date: expires } } });
  it('promo-only Pro still earns a month', () => {
    expect(proKind(ent('rc_promo_supernova_pro_custom', new Date(NOW + 10 * DAY).toISOString()), NOW)).toEqual({ paid: false, promoEndMs: NOW + 10 * DAY });
  });
  it('a subscription or lifetime is paid', () => {
    expect(proKind(ent('supernova_pro_yearly', new Date(NOW + 100 * DAY).toISOString()), NOW).paid).toBe(true);
    expect(proKind(ent('supernova_pro_lifetime', null), NOW).paid).toBe(true);
  });
  it('expired or no entitlement: free, no promo', () => {
    expect(proKind(ent('supernova_pro_monthly', new Date(NOW - DAY).toISOString()), NOW)).toEqual({ paid: false, promoEndMs: null });
    expect(proKind(ent('rc_promo_x', new Date(NOW - DAY).toISOString()), NOW)).toEqual({ paid: false, promoEndMs: null });
    expect(proKind({}, NOW)).toEqual({ paid: false, promoEndMs: null });
  });
});

describe('rewardFor', () => {
  it('free → month, paid → ambassador', () => {
    expect(rewardFor({ paid: false, earnedThisYear: null, nowYear: 2026 })).toBe('month');
    expect(rewardFor({ paid: true, earnedThisYear: null, nowYear: 2026 })).toBe('ambassador');
  });
  it('rewardFor cap: the 7th month in a year is capped; a new year starts again', () => {
    expect(rewardFor({ paid: false, earnedThisYear: { year: 2026, count: 5 }, nowYear: 2026 })).toBe('month');
    expect(rewardFor({ paid: false, earnedThisYear: { year: 2026, count: 6 }, nowYear: 2026 })).toBe('capped');
    expect(rewardFor({ paid: false, earnedThisYear: { year: 2025, count: 6 }, nowYear: 2026 })).toBe('month');
  });
  it('nextEarned counts within the year and restarts in a new one', () => {
    expect(nextEarned(null, 2026)).toEqual({ year: 2026, count: 1 });
    expect(nextEarned({ year: 2026, count: 2 }, 2026)).toEqual({ year: 2026, count: 3 });
    expect(nextEarned({ year: 2025, count: 6 }, 2026)).toEqual({ year: 2026, count: 1 });
  });
});

describe('stackedEndMs', () => {
  it('after any free time already running, else from now', () => {
    expect(stackedEndMs(null, NOW)).toBe(NOW + REFERRAL_MONTH_MS);
    expect(stackedEndMs(NOW + 10 * DAY, NOW)).toBe(NOW + 10 * DAY + REFERRAL_MONTH_MS);
    expect(stackedEndMs(NOW - DAY, NOW)).toBe(NOW + REFERRAL_MONTH_MS);
  });
});

describe('shouldReward', () => {
  it('only the first non-editorial trip of a referred friend', () => {
    expect(shouldReward({}, {})).toBe(true);
    expect(shouldReward({ rewardedAt: 5 }, {})).toBe(false);
    expect(shouldReward(undefined, {})).toBe(false);
    expect(shouldReward({}, { isEditorial: true })).toBe(false);
  });
});

describe('firstNameOf', () => {
  it('first word, trimmed, never empty', () => {
    expect(firstNameOf('Mark Olsen')).toBe('Mark');
    expect(firstNameOf('  ')).toBe('A friend');
    expect(firstNameOf(null)).toBe('A friend');
  });
});

import { secureRandom } from '../../functions/src/referrals';

describe('secureRandom (security review: codes must not be guessable)', () => {
  it('is in [0, 1) and gives valid, distinct codes', () => {
    for (let i = 0; i < 200; i++) { const r = secureRandom(); expect(r).toBeGreaterThanOrEqual(0); expect(r).toBeLessThan(1); }
    const codes = new Set(Array.from({ length: 200 }, () => newReferralCode(secureRandom)));
    expect(codes.size).toBe(200);
    codes.forEach((c) => expect(isReferralCode(c)).toBe(true));
  });
});

import { monthGrantEnd } from '../../functions/src/referrals';

describe('final review fixes: stacking from one stored base, deleted sharers', () => {
  it('monthGrantEnd: two months in a row never overlap, whatever RevenueCat says meanwhile', () => {
    const first = monthGrantEnd(null, NOW + 10 * DAY, NOW);
    expect(first).toBe(NOW + 10 * DAY + REFERRAL_MONTH_MS);
    // The second friend's run reads the same stale RevenueCat end — the stored end from the first wins.
    expect(monthGrantEnd(first, NOW + 10 * DAY, NOW)).toBe(first + REFERRAL_MONTH_MS);
    // A stored end long past starts again from now; a later RevenueCat end (a manual gift) is respected.
    expect(monthGrantEnd(NOW - 5 * DAY, null, NOW)).toBe(NOW + REFERRAL_MONTH_MS);
    expect(monthGrantEnd(NOW + DAY, NOW + 50 * DAY, NOW)).toBe(NOW + 50 * DAY + REFERRAL_MONTH_MS);
  });
  it('rewardFor: a sharer whose account is gone earns nothing', () => {
    expect(rewardFor({ paid: false, earnedThisYear: null, nowYear: 2026, referrerExists: false })).toBe('none');
    expect(rewardFor({ paid: true, earnedThisYear: null, nowYear: 2026, referrerExists: false })).toBe('none');
    expect(rewardFor({ paid: false, earnedThisYear: null, nowYear: 2026, referrerExists: true })).toBe('month');
  });
});

import { claimStep, inviterNameOf, rewardNotice } from '../../functions/src/referrals';

describe('claimStep (polish 2026-12-23): claim, retry the undelivered month, or refuse', () => {
  const base = { accountAgeMs: DAY, selfUid: 'me', codeOwnerUid: 'mark', blocked: false, existing: undefined };
  const undelivered = { referrerUid: 'mark', friendGrantedAt: null };
  it('nothing recorded yet: the same answers as canClaim', () => {
    expect(claimStep(base)).toBe('claim');
    expect(claimStep({ ...base, accountAgeMs: CLAIM_MAX_AGE_MS + 1 })).toBe('not_new');
    expect(claimStep({ ...base, codeOwnerUid: null })).toBe('invalid');
    expect(claimStep({ ...base, blocked: true })).toBe('invalid');
  });
  it('recorded but the month never arrived: retry, however old the account is by now', () => {
    expect(claimStep({ ...base, existing: undelivered })).toBe('retry');
    expect(claimStep({ ...base, existing: undelivered, accountAgeMs: CLAIM_MAX_AGE_MS * 5 })).toBe('retry');
  });
  it('retries even when the sharer has deleted their account and the code is gone', () => {
    expect(claimStep({ ...base, existing: undelivered, codeOwnerUid: null })).toBe('retry');
  });
  it('a block made since the claim stops the retry', () => {
    expect(claimStep({ ...base, existing: undelivered, blocked: true })).toBe('invalid');
  });
  it('already delivered (a month, or they had Pro): already', () => {
    expect(claimStep({ ...base, existing: { referrerUid: 'mark', friendGrantedAt: 5 } })).toBe('already');
    expect(claimStep({ ...base, existing: { referrerUid: 'mark', friendGrantedAt: 'has_pro' } })).toBe('already');
    expect(claimStep({ ...base, existing: { referrerUid: 'mark', friendGrantedAt: 5 }, codeOwnerUid: null })).toBe('already');
  });
});

describe('inviterNameOf', () => {
  it('a first name, or null when there is none to show', () => {
    expect(inviterNameOf({ fullName: 'Mark Olsen' })).toBe('Mark');
    expect(inviterNameOf({ displayName: 'Ana' })).toBe('Ana');
    expect(inviterNameOf({ fullName: '  ' })).toBeNull();
    expect(inviterNameOf(undefined)).toBeNull();
  });
});

describe('rewardNotice', () => {
  it('says what the sharer got', () => {
    expect(rewardNotice('month', 'Ana')).toEqual({ title: 'Ana made their first trip', body: 'You earned a month of Pro.' });
    expect(rewardNotice('ambassador', 'Ana').body).toBe('Thanks for spreading the word.');
  });
  it('capped: the friend still counts, the free months are used up', () => {
    expect(rewardNotice('capped', 'Ana')).toEqual({
      title: 'Ana made their first trip', body: "They count toward your total. You've earned this year's free months.",
    });
  });
});
