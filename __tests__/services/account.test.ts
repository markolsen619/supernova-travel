const mockStore: Record<string, string> = {};
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (k: string) => mockStore[k] ?? null),
  setItem: jest.fn(async (k: string, v: string) => { mockStore[k] = v; }),
  removeItem: jest.fn(async (k: string) => { delete mockStore[k]; }),
}));
const mockCall = jest.fn();
jest.mock('firebase/functions', () => ({ httpsCallable: () => () => mockCall() }));
const mockAuthSignOut = jest.fn(async () => undefined);
jest.mock('@/services/firebase', () => ({ functions: {}, auth: { signOut: () => mockAuthSignOut() } }));
const mockGoogle = jest.fn(async () => undefined);
jest.mock('@/services/oauth', () => ({ signOutGoogle: () => mockGoogle(), revokeAppleSignIn: async () => 'skipped' }));
jest.mock('@/services/revenuecat', () => ({ logOutRevenueCat: jest.fn(async () => undefined) }));

import { deleteAccount, signOutOfApp } from '@/services/account';
import { readPendingReferral, savePendingReferral } from '@/services/pendingReferral';

beforeEach(async () => {
  mockAuthSignOut.mockClear(); mockGoogle.mockReset().mockResolvedValue(undefined); mockCall.mockReset().mockResolvedValue({});
  await savePendingReferral('abcdefgh');
});

describe('a waiting referral code belongs to the person signing out', () => {
  it('signing out clears it before the next account can claim it', async () => {
    mockAuthSignOut.mockImplementationOnce(async () => { expect(await readPendingReferral()).toBeNull(); });
    await signOutOfApp();
    expect(mockAuthSignOut).toHaveBeenCalledTimes(1);
    expect(await readPendingReferral()).toBeNull();
  });
  it('still signs out when Google refuses', async () => {
    mockGoogle.mockRejectedValue(new Error('no session'));
    await signOutOfApp();
    expect(mockAuthSignOut).toHaveBeenCalledTimes(1);
  });
  it('deleting the account clears it too, but not when the server failed', async () => {
    mockCall.mockRejectedValueOnce(new Error('internal'));
    await expect(deleteAccount()).rejects.toThrow('internal');
    expect(await readPendingReferral()).toBe('abcdefgh');
    expect(await deleteAccount()).toBe('deleted');
    expect(await readPendingReferral()).toBeNull();
  });
});
