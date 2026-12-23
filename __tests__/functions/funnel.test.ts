import { funnelPatch, firstTripKind, revenueCatMilestone, callableFields } from '../../functions/src/funnel';

describe('funnelPatch', () => {
  it('first value wins', () => {
    expect(funnelPatch(undefined, { paywallAt: 5, paywallFrom: 'screen' })).toEqual({ paywallAt: 5, paywallFrom: 'screen' });
    expect(funnelPatch({ paywallAt: 5, paywallFrom: 'screen' }, { paywallAt: 9, paywallFrom: 'hosted' })).toBeNull();
    expect(funnelPatch({ signedUpAt: 1 }, { signedUpAt: 2, tabsAt: 3 })).toEqual({ tabsAt: 3 });
  });
  it('ignores undefined values', () => {
    expect(funnelPatch(undefined, { tabsAt: undefined })).toBeNull();
  });
});

describe('firstTripKind', () => {
  it('reads how the trip was made', () => {
    expect(firstTripKind({ isAiGenerated: true })).toBe('ai');
    expect(firstTripKind({ source: 'photos' })).toBe('photos');
    expect(firstTripKind({ copiedFrom: { tripId: 't' } })).toBe('copy');
    expect(firstTripKind({})).toBe('manual');
  });
});

describe('revenueCatMilestone', () => {
  const pro = { entitlement_ids: ['supernova_pro'], environment: 'PRODUCTION' };
  it('trial, paid, lifetime and conversion', () => {
    expect(revenueCatMilestone({ ...pro, type: 'INITIAL_PURCHASE', period_type: 'TRIAL' }, undefined, 7)).toEqual({ trialAt: 7 });
    expect(revenueCatMilestone({ ...pro, type: 'INITIAL_PURCHASE', period_type: 'NORMAL' }, undefined, 7)).toEqual({ paidAt: 7 });
    expect(revenueCatMilestone({ ...pro, type: 'NON_RENEWING_PURCHASE' }, undefined, 7)).toEqual({ paidAt: 7 });
    expect(revenueCatMilestone({ ...pro, type: 'RENEWAL', period_type: 'NORMAL' }, { trialAt: 1 }, 9)).toEqual({ paidAt: 9, convertedAt: 9 });
  });
  it('revenueCatMilestone ignores refunds, expirations, cancellations, sandbox, other entitlements and renewals without a trial', () => {
    for (const type of ['CANCELLATION', 'EXPIRATION', 'BILLING_ISSUE', 'UNCANCELLATION', 'PRODUCT_CHANGE', 'TRANSFER']) {
      expect(revenueCatMilestone({ ...pro, type }, undefined, 7)).toBeNull();
    }
    expect(revenueCatMilestone({ ...pro, type: 'INITIAL_PURCHASE', period_type: 'TRIAL', environment: 'SANDBOX' }, undefined, 7)).toBeNull();
    expect(revenueCatMilestone({ type: 'INITIAL_PURCHASE', entitlement_ids: ['other'], environment: 'PRODUCTION' }, undefined, 7)).toBeNull();
    expect(revenueCatMilestone({ ...pro, type: 'RENEWAL', period_type: 'NORMAL' }, { paidAt: 1 }, 9)).toBeNull();
    expect(revenueCatMilestone({ ...pro, type: 'RENEWAL', period_type: 'NORMAL' }, { trialAt: 1, paidAt: 5, convertedAt: 5 }, 9)).toBeNull();
  });
});

describe('callableFields', () => {
  it('accepts only the allowed steps and values', () => {
    expect(callableFields({ step: 'tabs', platform: 'ios', method: 'apple' }, 4)).toEqual({ tabsAt: 4, platform: 'ios', method: 'apple' });
    expect(callableFields({ step: 'tabs', platform: 'windows', method: 'x' }, 4)).toEqual({ tabsAt: 4, platform: 'unknown', method: 'unknown' });
    expect(callableFields({ step: 'paywall', from: 'hosted' }, 4)).toEqual({ paywallAt: 4, paywallFrom: 'hosted' });
    expect(callableFields({ step: 'paywall', from: 'nope' }, 4)).toBeNull();
    expect(callableFields({ step: 'paid' }, 4)).toBeNull();
    expect(callableFields(null, 4)).toBeNull();
  });
});

import { funnelWrite } from '../../functions/src/funnel';

describe('final review fixes', () => {
  it('I3: platform and sign-in method arrive as soon as the profile exists, not only at the tabs', () => {
    expect(callableFields({ step: 'signed_up_meta', platform: 'android', method: 'google' }, 4)).toEqual({ platform: 'android', method: 'google' });
  });
  it('M1: promotional (gifted) Pro is never a trial or a purchase', () => {
    const pro = { entitlement_ids: ['supernova_pro'], environment: 'PRODUCTION' };
    expect(revenueCatMilestone({ ...pro, type: 'INITIAL_PURCHASE', period_type: 'PROMOTIONAL' }, undefined, 7)).toBeNull();
    expect(revenueCatMilestone({ ...pro, type: 'NON_RENEWING_PURCHASE', store: 'PROMOTIONAL' }, undefined, 7)).toBeNull();
  });
  it('M4: nothing is written for an account that no longer exists', () => {
    expect(funnelWrite(undefined, { firstTripAt: 1 }, false)).toBeNull();
    expect(funnelWrite(undefined, { firstTripAt: 1 }, true)).toEqual({ firstTripAt: 1 });
  });
});

describe('referredAt (referral program)', () => {
  it('is a first-write-wins funnel field', () => {
    expect(funnelPatch(undefined, { referredAt: 3 })).toEqual({ referredAt: 3 });
    expect(funnelPatch({ referredAt: 3 }, { referredAt: 9 })).toBeNull();
  });
});
