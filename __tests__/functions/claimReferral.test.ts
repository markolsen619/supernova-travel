/** claimReferral against an in-memory Firestore: what two claims at once and a retry actually write and grant. */
const mockDocs = new Map<string, Record<string, unknown>>();
let mockTx: Promise<unknown> = Promise.resolve();
const mockSnap = (path: string) => ({ exists: mockDocs.has(path), data: () => mockDocs.get(path) });
const mockSet = (path: string, data: Record<string, unknown>, merge?: boolean) => {
  mockDocs.set(path, merge ? { ...mockDocs.get(path), ...data } : data);
};
const mockDoc = (path: string) => ({
  path,
  get: async () => mockSnap(path),
  update: async (data: Record<string, unknown>) => {
    if (!mockDocs.has(path)) throw new Error('NOT_FOUND');
    mockSet(path, data, true);
  },
});
type MockRef = ReturnType<typeof mockDoc>;
const mockDb = {
  doc: mockDoc,
  // One transaction at a time, as Firestore makes two that touch the same documents behave.
  runTransaction: (fn: (tx: unknown) => Promise<unknown>) => {
    const run = mockTx.then(() => fn({
      get: async (ref: MockRef) => mockSnap(ref.path),
      set: (ref: MockRef, data: Record<string, unknown>, opts?: { merge?: boolean }) => mockSet(ref.path, data, opts?.merge),
    }));
    mockTx = run.catch(() => undefined);
    return run;
  },
};
let mockCreated = new Date().toISOString();
jest.mock('../../functions/node_modules/firebase-admin', () => ({
  firestore: Object.assign(() => mockDb, { FieldValue: { serverTimestamp: () => 'now' } }),
  auth: () => ({ getUser: async () => ({ metadata: { creationTime: mockCreated } }) }),
}));
jest.mock('../../functions/node_modules/firebase-functions/lib/v2', () => ({
  https: {
    onCall: (_opts: unknown, handler: unknown) => handler,
    HttpsError: class extends Error { code: string; constructor(c: string, message: string) { super(message); this.code = c; } },
  },
  logger: { warn: jest.fn(), error: jest.fn() },
}));
const mockBlocked = jest.fn(async (_a: string, _b: string) => false);
jest.mock('../../functions/src/moderationEvents', () => ({ isBlockedBetween: (a: string, b: string) => mockBlocked(a, b) }));
jest.mock('../../functions/src/notify', () => ({ notifyUser: jest.fn() }));
const mockStamp = jest.fn(async () => undefined);
jest.mock('../../functions/src/funnelFunctions', () => ({ stampFunnel: () => mockStamp() }));

const CODE = 'abcdefgh';
let grants = 0;
let grantFails = false;
let claim: (req: unknown) => Promise<{ status: string; inviterFirstName?: string }>;
const asFriend = { auth: { uid: 'friend' }, data: { code: CODE } };

beforeAll(() => {
  process.env.REVENUECAT_SECRET_API_KEY = 'test';
  claim = require('../../functions/src/referralFunctions').claimReferral;
});
beforeEach(() => {
  mockDocs.clear();
  mockDocs.set(`referralCodes/${CODE}`, { uid: 'mark' });
  mockDocs.set('users/mark', { fullName: 'Mark Olsen' });
  mockDocs.set('users/friend', { fullName: 'Ana Silva' });
  mockCreated = new Date().toISOString();
  mockBlocked.mockReset().mockResolvedValue(false);
  mockStamp.mockClear();
  grants = 0; grantFails = false;
  global.fetch = jest.fn(async (url: string) => {
    if (url.endsWith('/promotional')) {
      if (grantFails) return { ok: false, status: 500 };
      grants++;
    }
    return { ok: true, json: async () => ({ subscriber: {} }) };
  }) as unknown as typeof fetch;
});

describe('claimReferral', () => {
  it('one claim: a month, the inviter named, counted once', async () => {
    expect(await claim(asFriend)).toMatchObject({ status: 'granted', inviterFirstName: 'Mark' });
    expect(grants).toBe(1);
    expect(mockDocs.get('users/mark/private/referral')).toMatchObject({ joined: 1 });
  });
  it('two at once: one wins; the other answers already, grants nothing and stamps nothing', async () => {
    const statuses = (await Promise.all([claim(asFriend), claim(asFriend)])).map((r) => r.status).sort();
    expect(statuses).toEqual(['already', 'granted']);
    expect(grants).toBe(1);
    expect(mockStamp).toHaveBeenCalledTimes(1);
    expect(mockDocs.get('users/mark/private/referral')).toMatchObject({ joined: 1 });
  });
  it('a failed grant is retried from the friend’s own record after the sharer deleted their account', async () => {
    grantFails = true;
    await expect(claim(asFriend)).rejects.toMatchObject({ code: 'unavailable' });
    grantFails = false;
    ['users/mark', 'users/mark/private/referral', `referralCodes/${CODE}`].forEach((p) => mockDocs.delete(p));
    mockCreated = new Date(Date.now() - 30 * 86_400_000).toISOString();
    const res = await claim(asFriend);
    expect(res.status).toBe('granted');
    expect(res.inviterFirstName).toBeUndefined();
    expect(grants).toBe(1);
    expect(mockDocs.has('users/mark/private/referral')).toBe(false);
  });
  it('a retry checks blocks against whoever invited them, even with the code gone', async () => {
    mockDocs.set('referrals/friend', { referrerUid: 'mark', code: CODE, friendGrantedAt: null });
    mockDocs.delete(`referralCodes/${CODE}`);
    mockBlocked.mockResolvedValue(true);
    expect(await claim(asFriend)).toEqual({ status: 'invalid' });
    expect(mockBlocked).toHaveBeenCalledWith('friend', 'mark');
    expect(grants).toBe(0);
  });
});
