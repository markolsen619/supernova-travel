const mockStore: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore[k] ?? null),
  setItem: jest.fn(async (k: string, v: string) => { mockStore[k] = v; }),
  removeItem: jest.fn(async (k: string) => { delete mockStore[k]; }),
}));
const mockCall = jest.fn();
jest.mock('firebase/functions', () => ({ httpsCallable: () => (data: unknown) => mockCall(data) }));
jest.mock('@/services/firebase', () => ({ functions: {} }));

import { claimPendingReferral } from '@/services/referral';
import { readPendingReferral, savePendingReferral } from '@/services/pendingReferral';

beforeEach(() => { for (const k of Object.keys(mockStore)) delete mockStore[k]; mockCall.mockReset(); });

describe('claimPendingReferral', () => {
  it('two callers at once share one claim and both get its answer', async () => {
    await savePendingReferral('abcdefgh');
    mockCall.mockResolvedValue({ data: { status: 'granted', inviterFirstName: 'Mark' } });
    const [a, b] = await Promise.all([claimPendingReferral('u1'), claimPendingReferral('u1')]);
    expect(mockCall).toHaveBeenCalledTimes(1);
    expect(a).toEqual({ status: 'granted', inviterFirstName: 'Mark' });
    expect(b).toEqual(a);
  });
  it('a final answer ends it: the code is gone and nothing is sent again', async () => {
    await savePendingReferral('abcdefgh');
    mockCall.mockResolvedValue({ data: { status: 'granted' } });
    await claimPendingReferral('u1');
    expect(await readPendingReferral()).toBeNull();
    expect(await claimPendingReferral('u1')).toBeNull();
    expect(mockCall).toHaveBeenCalledTimes(1);
  });
  it('a failed claim keeps the code, and the next attempt sends it again', async () => {
    await savePendingReferral('abcdefgh');
    mockCall.mockRejectedValueOnce(new Error('unavailable'));
    expect(await claimPendingReferral('u1')).toBeNull();
    expect(await readPendingReferral()).toBe('abcdefgh');
    mockCall.mockResolvedValueOnce({ data: { status: 'granted' } });
    expect(await claimPendingReferral('u1')).toEqual({ status: 'granted' });
  });
  it('another account never joins this one’s claim', async () => {
    await savePendingReferral('abcdefgh');
    mockCall.mockResolvedValue({ data: { status: 'already' } });
    await Promise.all([claimPendingReferral('u1'), claimPendingReferral('u2')]);
    expect(mockCall).toHaveBeenCalledTimes(2);
  });
});
