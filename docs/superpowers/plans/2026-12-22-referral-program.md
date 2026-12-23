# Referral Program Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** "Give a month, get a month". Personal invite links give a joining friend 30 days of promotional Pro. When that friend saves their first trip, the sharer gets 30 days if free, or the Supernova Ambassador badge if paying or lifetime.

**Architecture:**
- **Server rules:** pure, in `functions/src/referrals.ts`.
- **Server wiring:** in `functions/src/referralFunctions.ts`:
  - `getReferralCode` creates the personal code;
  - `claimReferral` lets a new account claim a code and gets its own month through RevenueCat promotional `end_time_ms`, the same call as `claimAndroidGift`;
  - `rewardReferrer` runs from the existing `onTripCreatedFunnel`;
  - `referralPage` is the link page, served by Hosting on `/r/**`.
- **App:** the invite screen, a one-time card on the first trip, and the badge. The claim reuses the trip-invite plumbing (pending link, Play install referrer, one clipboard read), extended so one read recognises both trip invites and referrals.

**Tech Stack:** Firebase Functions v2, Firestore, RevenueCat REST v1, Expo Router, TanStack Query, Jest (pure tests).

**Spec:** `docs/superpowers/specs/2026-12-22-referral-program-design.md`

## Global Constraints

**Codes and links:**
- Code: 8 characters from `abcdefghijkmnpqrstuvwxyz23456789` (no 0/1/l/o). Never changes.
- Link: `https://supernovatravel.xyz/r/{code}`.

**Rewards and limits:**
- The friend's month: 30 days of promotional Pro, once per account, only for accounts under **7 days** old; never your own code or across a block either way. Skipped (status `has_pro`) when the friend already has Pro.
- The sharer's reward, decided when the friend's **first trip** is created:
  - **`month`** when the sharer has no non-promotional Pro (free, or Pro only through promotional grants). It's 30 days added after their current promotional end: `stackedEndMs = max(currentPromoEnd ?? 0, now) + 30 days`.
  - **`ambassador`** when the sharer has a paid subscription or lifetime, i.e. a Pro entitlement whose `product_identifier` doesn't start with `rc_promo`. Sets `users/{uid}.ambassador = true`.
  - **`capped`** once the sharer has earned **6 months in the calendar year**. The friend still counts.

**Data and access:**
- Server only: `referralCodes/{code}`, `referrals/{friendUid}`, and `users/{uid}/private/referral` (owner may read).
- `users/{uid}.ambassador`: clients can't write it (it joins `serverTierFields()`), but anyone can read it.

**Privacy:** each side sees only the other's **first name**.

**Notifications:** type `referral_reward`, carrying `profileUid` = the sharer's own uid, routed to `/invite`.

**Copy (exact):**
- Share message: `I plan my trips with Supernova. Join with my link and get a month of Pro free: {url}`.
- The screen's title: "Give a month, get a month".
- The friend's success screen: "A month of Pro, from {First}".

**Release:** server deploy on the owner's OK. App: version **1.2.4** store build (the intent filter changes). Repo rules apply: no secrets, the public repo, and UI by `.claude/skills/supernova-design/SKILL.md`.

## Review Focus

1. **A sharer with free promotional Pro** (an earlier referral month, or the Android gift) gets **another month**, not the badge. One with a real subscription or lifetime gets the badge. Pinned in Task 1 (`promo-only Pro still earns a month`).
2. **Stacking:** two friends' first trips give two months back to back, never overlapping, and an expired promo starts from now. Pinned in Task 1 (`stackedEndMs`).
3. **One clipboard or install read serves both kinds:** a copied `/r/` link on an iPhone isn't swallowed by the trip-invite parser, and a `ref=` Play referrer isn't lost. Pinned in Task 4 (`parseReferralCode`, `parseInstallReferrer keeps invite and ref`).
4. **Abuse:** your own code, an account a week old, a second claim, a blocked pair, a 7th month in a year. Each is refused or capped. Pinned in Task 1 (`canClaim`, `rewardFor cap`).
5. **A friend's later trips** never reward again, and an editorial trip never rewards. Pinned in Task 1 (`shouldReward`).

---

### Task 1: Referral rules (pure, server)

**Files:**
- Create: `functions/src/referrals.ts`
- Modify: `functions/src/tierEvents.ts` (add `product_identifier?: string | null` to `RevenueCatSubscriberEntitlement`)
- Test: `__tests__/functions/referrals.test.ts`

**Interfaces:**
- Produces:
  - `export const REFERRAL_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789'`
  - `export const REFERRAL_MONTH_MS = 30 * 86_400_000`
  - `export const REFERRAL_YEARLY_CAP = 6`
  - `export const CLAIM_MAX_AGE_MS = 7 * 86_400_000`
  - `export function newReferralCode(random: () => number): string`
  - `export const isReferralCode = (s: unknown): s is string`
  - `export function referralUrl(code: string): string`
  - `export function canClaim(a: { accountAgeMs: number; alreadyClaimed: boolean; selfUid: string; referrerUid: string | null; blocked: boolean }): 'ok' | 'not_new' | 'already' | 'invalid'`
  - `export function proKind(sub: RevenueCatSubscriber | null | undefined, nowMs: number): { paid: boolean; promoEndMs: number | null }`
  - `export function rewardFor(a: { paid: boolean; earnedThisYear: { year: number; count: number } | null; nowYear: number }): 'month' | 'ambassador' | 'capped'`
  - `export function stackedEndMs(currentPromoEndMs: number | null, nowMs: number): number`
  - `export function shouldReward(ref: { rewardedAt?: unknown } | undefined, trip: { isEditorial?: unknown }): boolean`
  - `export function firstNameOf(full: unknown): string`
  - `export function nextEarned(prev: { year: number; count: number } | null, nowYear: number): { year: number; count: number }`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/functions/referrals.test.ts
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/functions/referrals.test.ts`
Expected: FAIL (cannot find module).

- [ ] **Step 3: Implement**

In `functions/src/tierEvents.ts`, add `product_identifier?: string | null;` to `RevenueCatSubscriberEntitlement`.

```ts
// functions/src/referrals.ts
/**
 * Referral program rules (spec docs/superpowers/specs/2026-12-22-referral-program-design.md): codes, who may claim,
 * what the sharer earns, and how free months stack. Pure — no firebase-admin.
 */
import { PRO_ENTITLEMENT_ID, type RevenueCatSubscriber } from './tierEvents';

export const REFERRAL_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
export const REFERRAL_MONTH_MS = 30 * 86_400_000;
export const REFERRAL_YEARLY_CAP = 6;
export const CLAIM_MAX_AGE_MS = 7 * 86_400_000;
const CODE_RE = new RegExp(`^[${REFERRAL_ALPHABET}]{8}$`);

export function newReferralCode(random: () => number): string {
  let out = '';
  for (let i = 0; i < 8; i++) out += REFERRAL_ALPHABET[Math.floor(random() * REFERRAL_ALPHABET.length) % REFERRAL_ALPHABET.length];
  return out;
}

export const isReferralCode = (s: unknown): s is string => typeof s === 'string' && CODE_RE.test(s);

export function referralUrl(code: string): string {
  return `https://supernovatravel.xyz/r/${code}`;
}

export function canClaim(a: { accountAgeMs: number; alreadyClaimed: boolean; selfUid: string; referrerUid: string | null; blocked: boolean }): 'ok' | 'not_new' | 'already' | 'invalid' {
  if (!a.referrerUid || a.referrerUid === a.selfUid || a.blocked) return 'invalid';
  if (a.alreadyClaimed) return 'already';
  if (a.accountAgeMs > CLAIM_MAX_AGE_MS) return 'not_new';
  return 'ok';
}

/** Paid = a live Pro entitlement that isn't a promotional grant (RevenueCat promo products start with rc_promo). */
export function proKind(sub: RevenueCatSubscriber | null | undefined, nowMs: number): { paid: boolean; promoEndMs: number | null } {
  const ent = sub?.entitlements?.[PRO_ENTITLEMENT_ID];
  if (!ent) return { paid: false, promoEndMs: null };
  const promo = String(ent.product_identifier ?? '').startsWith('rc_promo');
  const expires = ent.expires_date == null ? null : Date.parse(ent.expires_date);
  const live = expires === null || expires > nowMs;
  if (!live) return { paid: false, promoEndMs: null };
  if (promo) return { paid: false, promoEndMs: expires };
  return { paid: true, promoEndMs: null };
}

export function rewardFor(a: { paid: boolean; earnedThisYear: { year: number; count: number } | null; nowYear: number }): 'month' | 'ambassador' | 'capped' {
  if (a.paid) return 'ambassador';
  const count = a.earnedThisYear && a.earnedThisYear.year === a.nowYear ? a.earnedThisYear.count : 0;
  return count >= REFERRAL_YEARLY_CAP ? 'capped' : 'month';
}

export function nextEarned(prev: { year: number; count: number } | null, nowYear: number): { year: number; count: number } {
  return prev && prev.year === nowYear ? { year: nowYear, count: prev.count + 1 } : { year: nowYear, count: 1 };
}

export function stackedEndMs(currentPromoEndMs: number | null, nowMs: number): number {
  return Math.max(currentPromoEndMs ?? 0, nowMs) + REFERRAL_MONTH_MS;
}

export function shouldReward(ref: { rewardedAt?: unknown } | undefined, trip: { isEditorial?: unknown }): boolean {
  return !!ref && ref.rewardedAt == null && trip.isEditorial !== true;
}

export function firstNameOf(full: unknown): string {
  const first = typeof full === 'string' ? full.trim().split(/\s+/)[0] : '';
  return first || 'A friend';
}
```

- [ ] **Step 4: Run tests, build, commit**

Run: `npx jest __tests__/functions/referrals.test.ts && (cd functions && npm run build 2>&1 | tail -2)`
Expected: PASS; build OK.

```bash
git add functions/src/referrals.ts functions/src/tierEvents.ts __tests__/functions/referrals.test.ts
git commit -m "feat(referrals): codes, claim rules, paid vs promo Pro, rewards with a yearly cap, stacked months (pure)"
```

---

### Task 2: Server: code, claim and reward

**Files:**
- Create: `functions/src/referralFunctions.ts`
- Modify:
  - `functions/src/funnel.ts` and `funnelFunctions.ts` (`referredAt` field; call `rewardReferrer` from `onTripCreatedFunnel`);
  - `functions/src/index.ts`;
  - `functions/src/deleteAccount.ts`;
  - `firestore.rules` (`ambassador` in `serverTierFields()`; deny-all for the new collections).

**Interfaces:**
- Consumes: Task 1; `stampFunnel` (funnelFunctions); `notifyUser` (notify); `isBlockedBetween` (moderation); the RevenueCat REST pattern of `androidGiftFunctions.ts`.
- Produces:
  - callable `getReferralCode() → { code, url, joined, earnedMonths, earnedThisYear, ambassador, capped }`
  - callable `claimReferral({ code }) → { status: 'granted' | 'already' | 'has_pro' | 'not_new' | 'invalid', inviterFirstName?, endsAtMs? }`
  - `export async function rewardReferrer(friendUid: string, trip: Record<string, unknown>): Promise<void>` (never throws)

- [ ] **Step 1: Funnel field (test first)**

Add to `__tests__/functions/funnel.test.ts`:

```ts
describe('referredAt (referral program)', () => {
  it('is a first-write-wins funnel field', () => {
    expect(funnelPatch(undefined, { referredAt: 3 })).toEqual({ referredAt: 3 });
    expect(funnelPatch({ referredAt: 3 }, { referredAt: 9 })).toBeNull();
  });
});
```

Run: `npx jest __tests__/functions/funnel.test.ts`
Expected: FAIL at typecheck (ts-jest), or `referredAt` not in `FunnelDoc`. If Jest's transform skips type errors and the test passes, it still counts once `FunnelDoc` declares the field; record that as a Ruling.

Then in `functions/src/funnel.ts`, add `referredAt?: number;` to `FunnelDoc`. In `functions/src/funnelReport.ts`, add `['referred', 'referredAt']` to `STEPS`, plus `referred: 0` to the row initialiser and the `FunnelRow` step names (the type comes from `STEPS`). Add `'referred'` to `formatReport`'s `steps` list after `'paywall'`.

Run: `npx jest __tests__/functions/funnel.test.ts __tests__/functions/funnelReport.test.ts`
Expected: PASS. If `funnelReport.test.ts` uses `toMatchObject`, the extra field doesn't break it.

- [ ] **Step 2: `functions/src/referralFunctions.ts`**

Check the block helper's name and signature: `grep -n "export async function isBlockedBetween" functions/src/*.ts`.

```ts
/**
 * Referral program wiring (spec 2026-12-22): getReferralCode creates your link, claimReferral gives a new friend 30
 * days of promotional Pro and records who invited them, rewardReferrer (from onTripCreatedFunnel) pays the sharer when
 * that friend's first trip is created — a month if they don't pay, the Ambassador badge if they do.
 */
import * as functions from 'firebase-functions/v2';
import * as admin from 'firebase-admin';
import { PRO_ENTITLEMENT_ID, type RevenueCatSubscriber, tierFromSubscriber } from './tierEvents';
import {
  canClaim, firstNameOf, isReferralCode, newReferralCode, nextEarned, proKind, referralUrl, rewardFor, shouldReward,
  stackedEndMs, REFERRAL_MONTH_MS, REFERRAL_YEARLY_CAP,
} from './referrals';
import { isBlockedBetween } from './moderation';
import { notifyUser } from './notify';
import { stampFunnel } from './funnelFunctions';

const SECRET_API_KEY = process.env.REVENUECAT_SECRET_API_KEY ?? '';
const db = () => admin.firestore();

function rc(uid: string, path = '', init: RequestInit = {}): Promise<RevenueCatSubscriber> {
  return fetch(`https://api.revenuecat.com/v1/subscribers/${encodeURIComponent(uid)}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${SECRET_API_KEY}`, 'Content-Type': 'application/json', Accept: 'application/json' },
  }).then(async (res) => {
    if (!res.ok) throw new Error(`RevenueCat ${path || 'lookup'} failed with HTTP ${res.status}`);
    const body = (await res.json().catch(() => ({}))) as { subscriber?: RevenueCatSubscriber };
    return body.subscriber ?? {};
  });
}

async function grantPromo(uid: string, endMs: number): Promise<void> {
  await rc(uid, `/entitlements/${PRO_ENTITLEMENT_ID}/promotional`, { method: 'POST', body: JSON.stringify({ end_time_ms: endMs }) });
  // Mirror the tier like claimAndroidGift, so server limits see Pro at once.
  const readAtMs = Date.now();
  const tier = tierFromSubscriber(await rc(uid).catch(() => ({})), readAtMs);
  await db().doc(`users/${uid}`).update({
    tier: tier === 'free' ? 'pro' : tier,
    tierEventTimestampMs: readAtMs,
    tierEventId: `referral:${readAtMs}`,
    tierUpdatedAt: admin.firestore.FieldValue.serverTimestamp(),
  }).catch(() => undefined);
}

export const getReferralCode = functions.https.onCall({ region: 'us-central1', invoker: 'public' }, async (req) => {
  if (!req.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first');
  const uid = req.auth.uid;
  const privRef = db().doc(`users/${uid}/private/referral`);
  let priv = (await privRef.get()).data() ?? {};
  if (!isReferralCode(priv.code)) {
    for (let attempt = 0; attempt < 5 && !isReferralCode(priv.code); attempt++) {
      const code = newReferralCode(Math.random);
      await db().runTransaction(async (tx) => {
        const [codeSnap, mine] = await Promise.all([tx.get(db().doc(`referralCodes/${code}`)), tx.get(privRef)]);
        if (isReferralCode(mine.data()?.code)) { priv = mine.data()!; return; }
        if (codeSnap.exists) return; // collision: try another
        tx.set(db().doc(`referralCodes/${code}`), { uid, createdAt: admin.firestore.FieldValue.serverTimestamp() });
        tx.set(privRef, { code, joined: 0, earnedMonths: 0 }, { merge: true });
        priv = { ...(mine.data() ?? {}), code, joined: 0, earnedMonths: 0 };
      });
    }
    if (!isReferralCode(priv.code)) throw new functions.https.HttpsError('unavailable', "Couldn't make your link. Try again");
  }
  const user = (await db().doc(`users/${uid}`).get()).data() ?? {};
  const earned = priv.earnedThisYear as { year: number; count: number } | undefined;
  const nowYear = new Date().getUTCFullYear();
  return {
    code: priv.code as string, url: referralUrl(priv.code as string),
    joined: Number(priv.joined ?? 0), earnedMonths: Number(priv.earnedMonths ?? 0),
    earnedThisYear: earned && earned.year === nowYear ? earned.count : 0,
    capped: !!earned && earned.year === nowYear && earned.count >= REFERRAL_YEARLY_CAP,
    ambassador: user.ambassador === true,
  };
});

export const claimReferral = functions.https.onCall({ region: 'us-central1', invoker: 'public' }, async (req) => {
  if (!req.auth) throw new functions.https.HttpsError('unauthenticated', 'Sign in first');
  if (!SECRET_API_KEY) throw new functions.https.HttpsError('failed-precondition', 'Not configured');
  const uid = req.auth.uid;
  const code = (req.data as { code?: unknown })?.code;
  if (!isReferralCode(code)) return { status: 'invalid' as const };
  const codeSnap = await db().doc(`referralCodes/${code}`).get();
  const referrerUid = (codeSnap.data()?.uid as string | undefined) ?? null;
  const authUser = await admin.auth().getUser(uid);
  const accountAgeMs = Date.now() - Date.parse(authUser.metadata.creationTime);
  const refRef = db().doc(`referrals/${uid}`);
  const existing = (await refRef.get()).data();
  const blocked = referrerUid ? await isBlockedBetween(uid, referrerUid).catch(() => false) : false;
  const inviter = referrerUid ? (await db().doc(`users/${referrerUid}`).get()).data() ?? {} : {};
  const inviterFirstName = firstNameOf(inviter.fullName ?? inviter.displayName);

  // A claim already recorded (by this code) whose month never arrived: retry the month (idempotent).
  if (existing && existing.referrerUid === referrerUid && !existing.friendGrantedAt) {
    // fall through to the grant below
  } else {
    const decision = canClaim({ accountAgeMs, alreadyClaimed: !!existing, selfUid: uid, referrerUid, blocked });
    if (decision !== 'ok') return { status: decision === 'already' && existing?.referrerUid === referrerUid ? 'already' as const : decision };
    await db().runTransaction(async (tx) => {
      const [mine, priv] = await Promise.all([tx.get(refRef), tx.get(db().doc(`users/${referrerUid}/private/referral`))]);
      if (mine.exists) return;
      tx.set(refRef, { referrerUid, code, joinedAt: admin.firestore.FieldValue.serverTimestamp(), firstTripAt: null, rewardedAt: null, reward: null, friendGrantedAt: null });
      tx.set(db().doc(`users/${referrerUid}/private/referral`), { joined: Number(priv.data()?.joined ?? 0) + 1 }, { merge: true });
    });
    await stampFunnel(uid, { referredAt: Date.now() });
  }

  const subscriber = await rc(uid).catch(() => null);
  if (subscriber && tierFromSubscriber(subscriber, Date.now()) !== 'free') {
    await refRef.update({ friendGrantedAt: 'has_pro' }).catch(() => undefined);
    return { status: 'has_pro' as const, inviterFirstName };
  }
  const endsAtMs = Date.now() + REFERRAL_MONTH_MS;
  try {
    await grantPromo(uid, endsAtMs);
  } catch (error) {
    functions.logger.error('[claimReferral] grant failed', { uid, error: String(error).slice(0, 160) });
    throw new functions.https.HttpsError('unavailable', "Couldn't add your month yet. It'll try again next time");
  }
  await refRef.update({ friendGrantedAt: Date.now() });
  return { status: 'granted' as const, inviterFirstName, endsAtMs };
});

export async function rewardReferrer(friendUid: string, trip: Record<string, unknown>): Promise<void> {
  try {
    const refRef = db().doc(`referrals/${friendUid}`);
    const ref = (await refRef.get()).data();
    if (!shouldReward(ref, trip)) return;
    const referrerUid = ref!.referrerUid as string;
    const privRef = db().doc(`users/${referrerUid}/private/referral`);
    const sub = await rc(referrerUid).catch(() => null);
    const kind = proKind(sub, Date.now());
    const nowYear = new Date().getUTCFullYear();
    // Claim the reward in a transaction so two trips created at once can't pay twice.
    const reward = await db().runTransaction(async (tx) => {
      const [r, p] = await Promise.all([tx.get(refRef), tx.get(privRef)]);
      if (!shouldReward(r.data(), trip)) return null;
      const earned = (p.data()?.earnedThisYear as { year: number; count: number } | undefined) ?? null;
      const decided = rewardFor({ paid: kind.paid, earnedThisYear: earned, nowYear });
      tx.update(refRef, { firstTripAt: Date.now(), rewardedAt: Date.now(), reward: decided });
      if (decided === 'month') {
        tx.set(privRef, { earnedMonths: Number(p.data()?.earnedMonths ?? 0) + 1, earnedThisYear: nextEarned(earned, nowYear) }, { merge: true });
      }
      if (decided === 'ambassador') tx.update(db().doc(`users/${referrerUid}`), { ambassador: true });
      return decided;
    });
    if (!reward) return;
    if (reward === 'month') {
      await grantPromo(referrerUid, stackedEndMs(kind.promoEndMs, Date.now())).catch((error) =>
        functions.logger.error('[rewardReferrer] grant failed', { referrerUid, error: String(error).slice(0, 160) }));
    }
    const friend = (await db().doc(`users/${friendUid}`).get()).data() ?? {};
    const friendFirst = firstNameOf(friend.fullName ?? friend.displayName);
    const body = reward === 'month' ? 'You earned a month of Pro.' : reward === 'ambassador' ? 'Thanks for spreading the word.' : 'Thanks for spreading the word.';
    const title = `${friendFirst} made their first trip`;
    await notifyUser(referrerUid, {
      notification: { type: 'referral_reward', profileUid: referrerUid, title, body },
      push: { title, body },
    });
  } catch (error) {
    functions.logger.warn('[rewardReferrer] failed', { friendUid, error: String(error).slice(0, 160) });
  }
}
```

If `isBlockedBetween` lives elsewhere or has a different signature, adapt the import and ledger a Ruling. If `notifyUser`'s payload type requires other fields (check `functions/src/notify.ts`), match it.

- [ ] **Step 3: Wire it up**

**`functions/src/funnelFunctions.ts` (`onTripCreatedFunnel`):** after the `stampFunnel` call, add `await rewardReferrer(uid, trip);`. Import it from `./referralFunctions`. Watch for a circular import: `referralFunctions` imports `stampFunnel` from `funnelFunctions`. If that cycle breaks module loading, move `stampFunnel` into a new `functions/src/funnelStamp.ts` that both import, and ledger a Ruling.

**`functions/src/index.ts`:** `export { getReferralCode, claimReferral } from './referralFunctions';`

**`functions/src/deleteAccount.ts`:** next to the funnel cleanup, add:

```ts
  // Referral program (referralFunctions.ts): your code dies, your own referral record goes; rewards others got stay.
  const myRef = (await db.doc(`users/${uid}/private/referral`).get()).data();
  if (myRef?.code) await db.doc(`referralCodes/${myRef.code}`).delete().catch(() => undefined);
  await db.doc(`referrals/${uid}`).delete().catch(() => undefined);
```

**`firestore.rules`:**
- Add `'ambassador'` to the list returned by `serverTierFields()`.
- Beside the funnel block:

```
    // Referral program (functions/src/referralFunctions.ts): server-only.
    match /referralCodes/{code} { allow read, write: if false; }
    match /referrals/{uid} { allow read, write: if false; }
```

Check that `users/{uid}/private/{doc}` already allows owner read for `referral` (`grep -n "match /private/" firestore.rules`). If `private` docs are listed one by one, add `referral` with owner read and no client write.

- [ ] **Step 4: Build, tests, commit**

Run: `(cd functions && npm run build 2>&1 | tail -3) && npx jest __tests__/functions/referrals.test.ts __tests__/functions/funnel.test.ts __tests__/functions/funnelReport.test.ts`
Expected: build OK; PASS.

```bash
git add functions/src firestore.rules __tests__/functions/funnel.test.ts
git commit -m "feat(referrals): getReferralCode, claimReferral (friend's month), rewardReferrer on the first trip (month, badge or capped), funnel referredAt, rules, account deletion"
```

---

### Task 3: The link page

**Files:**
- Create: `functions/src/referralPage.ts` (pure HTML), `functions/src/referralPageFunction.ts` (onRequest)
- Modify: `firebase.json` (rewrite `/r/**`), `functions/src/index.ts`
- Test: `__tests__/functions/referralPage.test.ts`

**Interfaces:**
- Produces:
  - `export function referralPageHtml(a: { inviterFirstName: string | null; code: string | null }): string`
  - onRequest `referralPage`

- [ ] **Step 1: Failing test**

Read the trip-invite page builder first (`grep -n "export function" functions/src/tripInviteLinks.ts | head`), and copy its store-badge markup, `data-copy` attribute and `escapeHtml` helper names.

```ts
// __tests__/functions/referralPage.test.ts
import { referralPageHtml } from '../../functions/src/referralPage';

describe('referralPageHtml', () => {
  it('names the inviter by first name and offers the month', () => {
    const html = referralPageHtml({ inviterFirstName: 'Mark', code: 'abcdefgh' });
    expect(html).toContain('Mark invited you to Supernova');
    expect(html).toContain('a month of Pro free');
    expect(html).toContain('referrer=ref%3Dabcdefgh');
    expect(html).toContain('data-copy="https://supernovatravel.xyz/r/abcdefgh"');
  });
  it('escapes names and falls back for unknown codes', () => {
    expect(referralPageHtml({ inviterFirstName: '<b>x</b>', code: 'abcdefgh' })).not.toContain('<b>x</b>');
    const generic = referralPageHtml({ inviterFirstName: null, code: null });
    expect(generic).toContain('Join Supernova');
    expect(generic).not.toContain('referrer=ref');
  });
});
```

Run: `npx jest __tests__/functions/referralPage.test.ts`
Expected: FAIL (cannot find module).

- [ ] **Step 2: Implement**

`functions/src/referralPage.ts`:
- **Shape:** builds the HTML in the same style as the trip-invite page (dark star page, the official badges from `hosting/links/`).
- **Play link:** `https://play.google.com/store/apps/details?id=com.supernovatravel.app&referrer=ref%3D{code}`.
- **App Store link:** `https://apps.apple.com/app/id6810490710` with `data-copy="{referralUrl(code)}"` and the same inline script the trip-invite page uses to copy before following the link.
- **Copy:** title "{First} invited you to Supernova"; lede "Join and get a month of Pro free. Plan trips your way or with AI, and keep all your bookings in one place."
- **Generic page** (no code): title "Join Supernova", no referrer.
- **Escaping:** every interpolated value goes through the escape helper.

`functions/src/referralPageFunction.ts`:
- `onRequest({ region: 'us-central1', memory: '256MiB', maxInstances: 5 })`.
- Parses `/r/{code}` from `req.path`. If `isReferralCode(code)`, it reads `referralCodes/{code}`, then the inviter's `users/{uid}` `fullName`/`displayName` → `firstNameOf`.
- Responds with `Cache-Control: public, max-age=60, s-maxage=300` and `referralPageHtml(...)`.

`firebase.json`: add `{ "source": "/r/**", "function": { "functionId": "referralPage", "region": "us-central1" } }` beside the `/join/**` rewrite, matching that entry's exact shape.

`functions/src/index.ts`: `export { referralPage } from './referralPageFunction';`

- [ ] **Step 3: Tests, build, commit**

Run: `npx jest __tests__/functions/referralPage.test.ts && (cd functions && npm run build 2>&1 | tail -2)`
Expected: PASS; build OK.

```bash
git add functions/src/referralPage.ts functions/src/referralPageFunction.ts functions/src/index.ts firebase.json __tests__/functions/referralPage.test.ts
git commit -m "feat(referrals): the /r/{code} link page (first name, month offer, store links that carry the code)"
```

---

### Task 4: App rules (pure): parsing, copy, the card

**Files:**
- Create: `utils/referral.ts`
- Modify: `utils/inviteLinks.ts` (`parseInstallReferrer` returns both kinds)
- Test: `__tests__/utils/referral.test.ts`

**Interfaces:**
- Produces:
  - `export function parseReferralCode(text: string | null | undefined): string | null` (from `/r/{code}` links or a bare code)
  - `export function parseInstallReferrerAll(ref: string | null | undefined): { invite: string | null; referral: string | null }`
  - `export function referralCounterLine(r: { joined: number; earnedMonths: number; ambassador: boolean }): string`
  - `export function shouldShowReferralCard(a: { isOwner: boolean; ownTripCount: number; dismissed: boolean }): boolean`
  - `export const REFERRAL_SHARE_MESSAGE = (url: string) => string`
- Existing `parseInstallReferrer` keeps its signature (the invite token), implemented on top of `parseInstallReferrerAll`.

- [ ] **Step 1: Failing tests**

```ts
// __tests__/utils/referral.test.ts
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
```

Check the trip-invite token rule first (`grep -n "const TOKEN" utils/inviteLinks.ts`), and adjust the `invite` fixture so it matches `TOKEN`.

Run: `npx jest __tests__/utils/referral.test.ts`
Expected: FAIL (cannot find module).

- [ ] **Step 2: Implement**

```ts
// utils/referral.ts
/** Referral program rules on the phone (spec 2026-12-22): reading codes from links and the Play referrer, the counter
 *  line, and when the first-trip card shows. Pure. */
const ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
const CODE = new RegExp(`^[${ALPHABET}]{8}$`);
const LINK = new RegExp(`/r/([${ALPHABET}]{8})(?![${ALPHABET}])`);

export function parseReferralCode(text: string | null | undefined): string | null {
  if (!text) return null;
  const t = text.trim();
  if (CODE.test(t)) return t;
  const m = t.match(LINK);
  return m ? m[1] : null;
}

export function parseInstallReferrerAll(ref: string | null | undefined): { invite: string | null; referral: string | null } {
  const out = { invite: null as string | null, referral: null as string | null };
  if (!ref) return out;
  let decoded = ref;
  try { decoded = decodeURIComponent(ref); } catch { /* keep raw */ }
  for (const pair of decoded.split('&')) {
    const [k, v] = pair.split('=');
    if (k === 'ref' && v && CODE.test(v)) out.referral = v;
    if (k === 'invite' && v) out.invite = v; // validated by inviteLinks' TOKEN
  }
  return out;
}

export function referralCounterLine(r: { joined: number; earnedMonths: number; ambassador: boolean }): string {
  if (r.joined === 0) return 'No friends yet';
  const friends = `${r.joined} ${r.joined === 1 ? 'friend' : 'friends'} joined`;
  if (r.ambassador) return `${friends} · Supernova Ambassador`;
  return `${friends} · ${r.earnedMonths} free ${r.earnedMonths === 1 ? 'month' : 'months'} earned`;
}

export function shouldShowReferralCard(a: { isOwner: boolean; ownTripCount: number; dismissed: boolean }): boolean {
  return a.isOwner && a.ownTripCount === 1 && !a.dismissed;
}

export const REFERRAL_SHARE_MESSAGE = (url: string) => `I plan my trips with Supernova. Join with my link and get a month of Pro free: ${url}`;
```

In `utils/inviteLinks.ts`, rewrite `parseInstallReferrer` to:

```ts
export function parseInstallReferrer(ref: string | null | undefined): string | null {
  const { invite } = parseInstallReferrerAll(ref);
  return invite && TOKEN.test(invite) ? invite : null;
}
```

with `import { parseInstallReferrerAll } from '@/utils/referral';`.

Run: `npx jest __tests__/utils/referral.test.ts __tests__/utils/inviteLinks.test.ts`
Expected: PASS. The existing invite-link tests must stay green.

- [ ] **Step 3: Commit**

```bash
git add utils/referral.ts utils/inviteLinks.ts __tests__/utils/referral.test.ts
git commit -m "feat(referrals): parse /r/ links and ref= referrers alongside trip invites; counter copy; first-trip card rule (pure)"
```

---

### Task 5: App: claiming and data

**Files:**
- Create: `services/referral.ts`, `hooks/useReferral.ts`, `hooks/useReferralClaim.ts`, `app/r/[code].tsx`
- Modify:
  - `services/pendingInvite.ts` (the install referrer and the clipboard read also save a pending referral);
  - `app/(tabs)/_layout.tsx` (mount `useReferralClaim` after `usePendingInviteClaim`);
  - `utils/notificationRoute.ts` (`referral_reward` → `/invite`);
  - `app/pro-gift.tsx` (referral variant).

**Interfaces:**
- Consumes: Task 4; callables `getReferralCode`, `claimReferral`.
- Produces:
  - `export async function savePendingReferral(code: string): Promise<void>`
  - `export async function readPendingReferral(): Promise<string | null>`
  - `export async function clearPendingReferral(): Promise<void>`
  - `export async function claimPendingReferral(uid: string): Promise<{ status: string; inviterFirstName?: string; endsAtMs?: number } | null>`
  - `export function useReferral(): { data?: { code: string; url: string; joined: number; earnedMonths: number; earnedThisYear: number; capped: boolean; ambassador: boolean }; isLoading: boolean; share: () => Promise<void> }`
  - `export function useReferralClaim(): void`

- [ ] **Step 1: `services/pendingInvite.ts`**

- **Install referrer:** in `checkInstallReferrerOnce`, replace the parse with `const { invite, referral } = parseInstallReferrerAll(raw)`. Save `invite` (validated through `parseInstallReferrer(raw)`) as today, and `referral` through `savePendingReferral` (imported from `services/referral.ts`).
- **Clipboard:** in `inviteFromClipboardOnce`, after reading the string:

```ts
    const text = await Clipboard.getStringAsync();
    const referral = parseReferralCode(text);
    if (referral) await savePendingReferral(referral);
    return parseInviteToken(text);
```

- [ ] **Step 2: `services/referral.ts`**

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase';

/** A referral code waiting for the account (spec 2026-12-22), and the one claim. Never throws. */
const KEY = 'pendingReferral';
const checkedKey = (uid: string) => `referralChecked:${uid}`;

export async function savePendingReferral(code: string): Promise<void> {
  try { await AsyncStorage.setItem(KEY, code); } catch { /* best effort */ }
}
export async function readPendingReferral(): Promise<string | null> {
  try { return await AsyncStorage.getItem(KEY); } catch { return null; }
}
export async function clearPendingReferral(): Promise<void> {
  try { await AsyncStorage.removeItem(KEY); } catch { /* best effort */ }
}

export async function claimPendingReferral(uid: string): Promise<{ status: string; inviterFirstName?: string; endsAtMs?: number } | null> {
  try {
    if (await AsyncStorage.getItem(checkedKey(uid))) return null;
    const code = await readPendingReferral();
    if (!code) return null;
    const res = await httpsCallable<{ code: string }, { status: string; inviterFirstName?: string; endsAtMs?: number }>(functions, 'claimReferral')({ code });
    // Final answers end it; 'granted' too. A failed call (offline, grant failed) is tried next launch.
    await AsyncStorage.setItem(checkedKey(uid), res.data.status);
    await clearPendingReferral();
    return res.data;
  } catch {
    return null;
  }
}
```

**Circular import:** `services/pendingInvite.ts` imports from `services/referral.ts`, which doesn't import `pendingInvite`. That's fine.

- [ ] **Step 3: `hooks/useReferralClaim.ts`**

```ts
import { useEffect } from 'react';
import { router, type Href } from 'expo-router';
import { useQueryClient } from '@tanstack/react-query';
import { useAuthStore } from '@/stores/useAuthStore';
import { claimPendingReferral } from '@/services/referral';

/** After sign-up: claim a waiting referral once and show "A month of Pro, from {First}" (spec 2026-12-22). */
export function useReferralClaim() {
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const queryClient = useQueryClient();
  useEffect(() => {
    if (!uid) return;
    // After the trip-invite claim has read the clipboard / install referrer (usePendingInviteClaim, same layout).
    const timer = setTimeout(async () => {
      const res = await claimPendingReferral(uid);
      if (res?.status !== 'granted') return;
      useAuthStore.getState().setTier('pro');
      useAuthStore.getState().setServerTier('pro');
      try {
        const Purchases = (await import('react-native-purchases')).default;
        await Purchases.invalidateCustomerInfoCache();
        await Purchases.getCustomerInfo();
      } catch { /* next launch reads it */ }
      queryClient.invalidateQueries({ queryKey: ['referral', uid] });
      router.push(`/pro-gift?kind=referral&from=${encodeURIComponent(res.inviterFirstName ?? '')}&ends=${res.endsAtMs ?? ''}` as Href);
    }, 2500);
    return () => clearTimeout(timer);
  }, [uid, queryClient]);
}
```

Mount it in `app/(tabs)/_layout.tsx` right after `usePendingInviteClaim();` (`grep -n "usePendingInviteClaim" "app/(tabs)/_layout.tsx"`).

- [ ] **Step 4: `hooks/useReferral.ts`**

```ts
import { useCallback } from 'react';
import { Share } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useQuery } from '@tanstack/react-query';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase';
import { useAuthStore } from '@/stores/useAuthStore';
import { REFERRAL_SHARE_MESSAGE } from '@/utils/referral';

type ReferralInfo = { code: string; url: string; joined: number; earnedMonths: number; earnedThisYear: number; capped: boolean; ambassador: boolean };

/** Your invite link and counts (callable getReferralCode, which creates the code the first time). */
export function useReferral() {
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const { data, isLoading } = useQuery({
    queryKey: ['referral', uid],
    enabled: !!uid,
    staleTime: 60_000,
    queryFn: async () => (await httpsCallable<void, ReferralInfo>(functions, 'getReferralCode')()).data,
  });
  const share = useCallback(async () => {
    if (!data) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    await Share.share({ message: REFERRAL_SHARE_MESSAGE(data.url) }).catch(() => undefined);
  }, [data]);
  return { data, isLoading, share };
}
```

- [ ] **Step 5: `app/r/[code].tsx`**

```tsx
import { useEffect } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { savePendingReferral } from '@/services/referral';
import { parseReferralCode } from '@/utils/referral';
import { useAuthStore } from '@/stores/useAuthStore';

/** A referral link opened in the app (spec 2026-12-22): keep the code for the claim, then go on (sign-up or Home). */
export default function ReferralLink() {
  const { code } = useLocalSearchParams<{ code?: string }>();
  const user = useAuthStore((s) => s.user);
  useEffect(() => {
    const parsed = parseReferralCode(String(code ?? ''));
    void (async () => {
      if (parsed) await savePendingReferral(parsed);
      router.replace(user ? '/(tabs)' : '/(auth)/welcome');
    })();
  }, [code, user]);
  return null;
}
```

- [ ] **Step 6: Notifications and the success screen**

- **`utils/notificationRoute.ts`:** add `referral_reward: { idKey: 'profileUid', build: () => '/invite' },`.
- **`app/pro-gift.tsx`:** read `kind` and `from` params. When `kind === 'referral'`:
  - eyebrow "A GIFT FROM A FRIEND";
  - title `` `A month of Pro, from ${from || 'a friend'}` ``;
  - lede "Plan with AI as much as you like, keep every booking in your wallet, and get live flight updates — free for 30 days."

  Keep the existing Android-gift text otherwise. Read the current lede first (`sed -n 40,60p app/pro-gift.tsx`).

- [ ] **Step 7: Type-check, lint, tests, commit**

Run: `npx tsc --noEmit -p . 2>&1 | grep -E "referral|pendingInvite|pro-gift|notificationRoute|r/\[code\]|\(tabs\)/_layout" | head ; npx eslint services/referral.ts services/pendingInvite.ts hooks/useReferral.ts hooks/useReferralClaim.ts "app/r/[code].tsx" app/pro-gift.tsx utils/notificationRoute.ts 2>&1 | grep -E " error " | head ; npx jest 2>&1 | tail -4`
Expected: no type errors; no lint errors; all pass. If `__tests__/utils/notificationRoute.test.ts` checks the table's types, add a `referral_reward` case: `{ type: 'referral_reward', profileUid: 'u' }` → `/invite`.

```bash
git add services hooks "app/r" app/pro-gift.tsx utils/notificationRoute.ts "app/(tabs)/_layout.tsx" __tests__
git commit -m "feat(referrals): claim a waiting referral after sign-up (link, Play referrer, one clipboard read), the friend's success screen, notification route"
```

---

### Task 6: App screens: Invite friends, the first-trip card, the badge

**Files:**
- Create: `app/invite.tsx`, `components/referral/InviteFriendsCard.tsx`, `components/profile/AmbassadorBadge.tsx`
- Modify:
  - `app/_layout.tsx` (register the `invite` route as a modal, like `paywall`);
  - `app/settings/index.tsx` (row "Invite friends");
  - `app/(tabs)/profile.tsx` (row);
  - `app/trip/[id].tsx` (the card);
  - the profile headers (badge).
- Read `.claude/skills/supernova-design/SKILL.md` and run its checklist on each screen.

**Interfaces:**
- Consumes: Task 4 (`referralCounterLine`, `shouldShowReferralCard`); Task 5 (`useReferral`).

- [ ] **Step 1: `app/invite.tsx`**

The structure, following the email-import screen's layout (`WalletHeader`-style back header, 20 px margins, `useTheme` colours):
- **Eyebrow:** "INVITE FRIENDS".
- **Title:** "Give a month, get a month".
- **Body:** "A friend who joins with your link gets a month of Pro. When they plan their first trip, you get one too." Paying or lifetime members (data.ambassador, or the live tier being paid) instead see "…you become a Supernova Ambassador."
- **A card:** your link (selectable text) + `CopyButton` (the email-import screen's component).
- **The primary button:** **Share invite** → `share()`.
- **A counter section:** `referralCounterLine(data)`; when `data.capped`, also the line "You've earned the most free months for this year. Friends still count toward your total."
- **The empty state** (when `joined === 0`, below the button): `EmptyState` with the `UsersThree` icon, title "No friends yet", description "Your first invite is one tap away.", and no extra action (the primary button sits above, so one primary action).
- **Loading:** a skeleton line instead of the link.

Register it in `app/_layout.tsx` where `paywall` is declared, with the same options.

- [ ] **Step 2: Ways in**

- **`app/settings/index.tsx`:** add a `SettingsRow` "Invite friends" with the `Gift` icon → `router.push('/invite')`, in the section with Calendar / Notifications.
- **`app/(tabs)/profile.tsx`:** next to the Wallet button and ProPill row, add a compact "Invite friends" pill or row → `/invite`. Match `ProPill`'s style; check its layout first.

- [ ] **Step 3: The first-trip card, `components/referral/InviteFriendsCard.tsx`**

- **Content:** "Love it? Invite a friend · you both get a month of Pro", a secondary button **Invite**, and a dismiss ✕.
- **On the trip page** (`app/trip/[id].tsx`, under the title block, owner only): render it when `shouldShowReferralCard({ isOwner, ownTripCount, dismissed })`.
  - `ownTripCount` comes from the cached own-trips query the page or profile already uses (`grep -n "useTripList\|useOwnAndJoinedTrips" "app/trip/[id].tsx" app/\(tabs\)/profile.tsx`). Count only trips whose `authorUid === uid`.
  - `dismissed` is AsyncStorage `referralCardShown:{uid}`, set on dismiss **and** on tapping Invite.

- [ ] **Step 4: `components/profile/AmbassadorBadge.tsx`**

- **What it is:** a small pill: Phosphor `Medal` (duotone) plus "Ambassador", sized like other profile meta.
- **Accessibility:** `accessibilityLabel="Supernova Ambassador"`.
- **Where:** after the name in both the own-profile header and the public profile (`grep -n "displayName\|fullName" "app/(tabs)/profile.tsx" "app/user/[uid].tsx" | head`), shown when `profile.ambassador === true`.
- **Data:** add `ambassador?: boolean` to `UserProfile` in `types/index.ts`, and carry it through the public-profile fetch and `services/session.ts`'s profile hydration if they whitelist fields (check).

- [ ] **Step 5: Type-check, lint, the full suite, commit**

Run: `npx tsc --noEmit -p . 2>&1 | grep -c "error TS" ; npx eslint app/invite.tsx components/referral components/profile/AmbassadorBadge.tsx app/settings/index.tsx "app/(tabs)/profile.tsx" "app/trip/[id].tsx" "app/user/[uid].tsx" 2>&1 | grep -E " error " | head ; npx jest 2>&1 | tail -4`
Expected: 0 type errors; no lint errors; all pass.

```bash
git add app components types services
git commit -m "feat(referrals): Invite friends screen, ways in from Settings and Profile, first-trip card, Ambassador badge"
```

---

### Task 7: Config, disclosures, docs

**Files:**
- Modify: `app.json` (version 1.2.4; Android intent filters for `/r/`), `hosting/privacy.html`, `CLAUDE.md`
- Test: `__tests__/utils/appConfigReferral.test.ts`

- [ ] **Step 1: Failing config test**

```ts
// __tests__/utils/appConfigReferral.test.ts
import appJson from '../../app.json';

describe('referral links open the app on Android', () => {
  it('has /r/ intent filters on both hosts', () => {
    const json = JSON.stringify(appJson.expo.android);
    expect(json).toMatch(/"host":"supernova-a2125\.web\.app","pathPrefix":"\/r\/"/);
    expect(json).toMatch(/"host":"supernovatravel\.xyz","pathPrefix":"\/r\/"/);
  });
});
```

Run: `npx jest __tests__/utils/appConfigReferral.test.ts`
Expected: FAIL.

- [ ] **Step 2: Implement**

**`app.json`:**
- `expo.version` → `1.2.4`.
- In the Android intent filter that lists `/trip/`, `/join/` and `/post/`, add `{ "scheme": "https", "host": "supernova-a2125.web.app", "pathPrefix": "/r/" }` and `{ "scheme": "https", "host": "supernovatravel.xyz", "pathPrefix": "/r/" }`, keeping the key order `scheme, host, pathPrefix` so the test's regex matches.
- Check that `hosting/.well-known/assetlinks.json` is served for both hosts. It's one Hosting site, so it is.

**iOS associated domains:** unchanged for now (the spec: add `/r/*` to the AASA once most iPhones run 1.2.4). Until then the page's copy-then-download and the one clipboard read carry the code.

**`hosting/privacy.html`:** after the "Main steps in the app" item, add:

```html
    <li><strong>Invites:</strong> if you join through a friend's invite link, we record who invited you so we can give you both your free month. Each of you sees only the other's first name.</li>
```

**`CLAUDE.md`:** add a bullet after "Crash reporting and funnel":

```
- **Referral program** (spec `docs/superpowers/specs/2026-12-22-referral-program-design.md`; pure `functions/src/referrals.ts`, wiring `referralFunctions.ts` + `referralPage*.ts`; app `utils/referral.ts`, `services/referral.ts`, `hooks/useReferral.ts`, `hooks/useReferralClaim.ts`, `app/invite.tsx`, `app/r/[code].tsx`, `components/referral/InviteFriendsCard`, `components/profile/AmbassadorBadge`) — "give a month, get a month": `getReferralCode` makes your link `supernovatravel.xyz/r/{code}` (8 × `a-z2-9`, no 0/1/l/o; `referralCodes/{code}` server-only), Hosting `/r/**` → `referralPage` (inviter's first name, Play link with `referrer=ref%3D{code}`, App Store button copies the link). A new account (< 7 days, once, not yourself, no block) claims via `claimReferral` → 30 days of RevenueCat promotional Pro (`end_time_ms`) and `referrals/{uid}` (server-only); the code reaches the app by the link, Play's install referrer or the one clipboard read shared with trip invites (`parseInstallReferrerAll`, `parseReferralCode`). When that friend's first trip is created (`onTripCreatedFunnel` → `rewardReferrer`): no non-promo Pro (`proKind`: promo products start `rc_promo`) → 30 days stacked after any free time (`stackedEndMs`), at most 6 a year (`rewardFor` → `capped`); paid/lifetime → `users/{uid}.ambassador` (in `serverTierFields`, badge on profiles). Notification `referral_reward` → `/invite`. Funnel `referredAt`. `deleteAccount` removes your code and `referrals/{uid}`. iOS AASA `/r/*` waits until most iPhones run 1.2.4
```

- [ ] **Step 3: Tests, commit**

Run: `npx jest __tests__/utils/appConfigReferral.test.ts && npx jest 2>&1 | tail -4`
Expected: PASS; all pass.

```bash
git add app.json hosting/privacy.html CLAUDE.md __tests__/utils/appConfigReferral.test.ts
git commit -m "chore(referrals): /r/ app links on Android, version 1.2.4, privacy policy, CLAUDE.md"
```

---

## Self-review notes

- **Spec coverage:**

  | Spec item | Task |
  |---|---|
  | Codes and the link | 1, 2, 3 |
  | Claim rules and the friend's month | 1, 2 |
  | Reward on the first trip (month / badge / cap; stacking; promo vs paid) | 1, 2 |
  | Counter and screen | 4, 6 |
  | Card | 4, 6 |
  | Badge | 2, 6 |
  | Link page | 3 |
  | Carrying the code (link, install referrer, clipboard) | 4, 5 |
  | Notification | 2, 5 |
  | Funnel | 2 |
  | Account deletion | 2 |
  | Rules | 2 |
  | Privacy policy | 7 |
  | Version and links | 7 |
- **Ruling (plan-level): paid means a live Pro entitlement whose product isn't `rc_promo…`.**
  - Why: the spec's "free vs paying" is decided by this, so a member on free Pro time (the Android gift or earlier referral months) keeps earning months.
  - Cost if wrong: such a member gets the badge instead.
- **Ruling (plan-level): the link host is `supernovatravel.xyz`,** the same Hosting site as `supernova-a2125.web.app`. Android intent filters cover both; iOS universal links stay off until the AASA change in the spec.
- **Ruling (plan-level): the first-trip card shows on the trip page when the owner has exactly one own trip.**
  - Why: it's a simple, testable rule, rather than piggy-backing on `openCreatedTrip`'s moment, which the notifications intro already uses.
  - Cost if wrong: someone whose first trip was a joined one doesn't see the card until they create their own.
