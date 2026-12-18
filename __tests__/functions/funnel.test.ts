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
