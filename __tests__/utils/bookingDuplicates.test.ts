// __tests__/utils/bookingDuplicates.test.ts
import { duplicatePairs, pairKey } from '@/utils/bookingDuplicates';

const r = (id: string, d: Record<string, unknown>) => ({ id, kind: 'reservation' as const, data: d });
const p = (id: string, d: Record<string, unknown>) => ({ id, kind: 'boarding_pass' as const, data: d });

describe('duplicatePairs', () => {
  it('two reservations with the same code on the same day are a sure pair', () => {
    const out = duplicatePairs([], [r('a', { type: 'hotel', title: 'Sacher', checkIn: '2026-11-24', confirmationCode: '4471-2290' }), r('b', { type: 'hotel', title: 'Hotel Sacher Wien', checkIn: '2026-11-24', confirmationCode: '44712290' })], new Set());
    expect(out).toEqual([{ kind: 'reservation', a: 'a', b: 'b', sure: true, key: pairKey('a', 'b') }]);
  });
  it('same code, different day (outbound and return train) is not a pair', () => {
    expect(duplicatePairs([], [r('a', { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2026-11-21', confirmationCode: 'RJ8821' }), r('b', { type: 'activity', transitMode: 'train', title: 'RJ', checkIn: '2026-11-24', confirmationCode: 'RJ8821' })], new Set())).toEqual([]);
  });
  it('same flight within 18 h is a sure pair', () => {
    expect(duplicatePairs([p('x', { flightNumber: 'KL 1357', departureTime: '2026-11-17T15:10:00Z' }), p('y', { flightNumber: 'KL1357', departureTime: '2026-11-17T15:10:00Z' })], [], new Set()))
      .toEqual([{ kind: 'boarding_pass', a: 'x', b: 'y', sure: true, key: pairKey('x', 'y') }]);
  });
  it('a probable pair is flagged as not sure; a dismissed pair is hidden', () => {
    const list = [r('a', { type: 'hotel', title: 'Parliament Hotel', checkIn: '2026-11-21' }), r('b', { type: 'hotel', title: 'Parliament Boutique', checkIn: '2026-11-21', confirmationCode: 'BK1234' })];
    expect(duplicatePairs([], list, new Set())[0].sure).toBe(false);
    expect(duplicatePairs([], list, new Set([pairKey('b', 'a')]))).toEqual([]);
  });
  it('each booking appears in at most one pair', () => {
    const t = (id: string) => r(id, { type: 'restaurant', title: 'Lokál', checkIn: '2026-11-20', confirmationCode: 'LOK1234' });
    expect(duplicatePairs([], [t('a'), t('b'), t('c')], new Set())).toHaveLength(1);
  });
  it('two tickets from the same email are two travellers, never duplicates (owner wallet, 2026-12-11)', () => {
    const t = (id: string, who: string) => r(id, { type: 'activity', title: '24 Hours Digital VIENNA', checkIn: '2026-11-24', confirmationCode: '2026112431764', emailImportId: 'e1', notes: `For: ${who}` });
    expect(duplicatePairs([], [t('a', 'Mark Olsen'), t('b', 'Kelly Dibernar')], new Set())).toEqual([]);
  });
});

import { mergeOrder } from '@/utils/bookingDuplicates';

describe('mergeOrder (final review, raised M9)', () => {
  it('keeps the booking with more filled in, whichever screen asks', () => {
    const full = { id: 'a', seat: '1A', address: 'x', code: '' }; const less = { id: 'b', seat: '1A' }; const bare = { id: 'a' };
    expect(mergeOrder(full, less)).toEqual({ keepId: 'a', dropId: 'b' });
    expect(mergeOrder(bare, less)).toEqual({ keepId: 'b', dropId: 'a' });
  });
});
