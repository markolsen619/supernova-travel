import { weekKey, funnelRows } from '../../functions/src/funnelReport';

const DAY = 86_400_000;
const MON = Date.UTC(2026, 11, 14); // Monday

describe('weekKey', () => {
  it('is the Monday (UTC) of the week', () => {
    expect(weekKey(MON + 3 * DAY)).toBe('2026-12-14');
    expect(weekKey(MON - 1)).toBe('2026-12-07');
  });
});

describe('funnelRows', () => {
  const docs = [
    { uid: 'a', data: { signedUpAt: MON, platform: 'ios', tabsAt: MON, firstTripAt: MON + 2 * DAY, paywallAt: MON + DAY, trialAt: MON + DAY } },
    { uid: 'b', data: { signedUpAt: MON + DAY, platform: 'android', tabsAt: MON + DAY } },
    { uid: 'demo', data: { signedUpAt: MON, platform: 'ios', firstTripAt: MON } },
    { uid: 'ghost', data: { paywallAt: MON } },
  ];
  it('counts each step per week and platform, with an all row', () => {
    const rows = funnelRows(docs as never, new Set(['demo']), MON + 6 * DAY, 4);
    const all = rows.find((r) => r.week === '2026-12-14' && r.platform === 'all')!;
    expect(all).toMatchObject({ signedUp: 2, tabs: 2, firstTrip: 1, paywall: 1, trial: 1, paid: 0 });
    expect(all.medianDaysToTrip).toBe(2);
    expect(rows.find((r) => r.platform === 'ios')!.signedUp).toBe(1);
  });
  it('excludes test accounts', () => {
    const rows = funnelRows(docs as never, new Set(['demo', 'a', 'b']), MON + 6 * DAY, 4);
    expect(rows.every((r) => r.signedUp === 0)).toBe(true);
  });
  it('skips rows without a sign-up and weeks older than asked', () => {
    const rows = funnelRows([...docs, { uid: 'old', data: { signedUpAt: MON - 60 * DAY, platform: 'ios' } }] as never, new Set(), MON + 6 * DAY, 1);
    expect(rows.map((r) => r.week)).toEqual(['2026-12-14', '2026-12-14', '2026-12-14']);
  });
});
