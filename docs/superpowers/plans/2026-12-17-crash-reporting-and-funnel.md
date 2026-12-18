# Crash Reporting and Funnel Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Readable crash reports (native and JavaScript) with email alerts through Sentry, plus first-party funnel milestones per account that a script can report on.

**Architecture:**
- **Crashes:**
  - `@sentry/react-native` with its Expo plugin; Metro is wrapped for debug ids, and EAS uploads source maps.
  - Options and the scrubber are pure (`utils/crashReporting.ts`, `utils/crashScrub.ts`).
  - Init runs in `services/crashReporting.ts`, called first thing in `app/_layout.tsx`.
- **Funnel:**
  - A server-only `funnel/{uid}` document, stamped once per step.
  - Server steps come from triggers and the existing callables and webhook. Phone steps go through a `funnelStep` callable.
  - Pure rules live in `functions/src/funnel.ts`; the read-only report is `scripts/funnel-report.mjs`.

**Tech Stack:** Expo SDK 54, `@sentry/react-native` 7.x, Firebase Functions v2, Firestore, `expo-crypto`, `expo-updates`, Jest (pure tests).

**Spec:** `docs/superpowers/specs/2026-12-17-crash-reporting-and-funnel-design.md`

## Global Constraints

**What crash reports may contain:**
- Never email, name, username, IP address, trip content, bookings or messages.
- `sendDefaultPii: false`, `tracesSampleRate: 0`, `profilesSampleRate: 0`, no replay, `attachScreenshot: false`, `attachViewHierarchy: false`.
- The user id = the first 16 hex characters of SHA-256(`supernova:` + uid), computed on the phone.
- Scrubber:
  - emails → `[email]`;
  - URL query strings removed;
  - `/join/{x}`, `/cal/{x}` and `/wallet/apple/{x}` → `…/[token]`;
  - `{token}@supernovatravel.xyz` → `[import-address]`;
  - console and `ui.input` breadcrumbs dropped;
  - strings ≤ 500 characters.

**When reporting runs:** only with `EXPO_PUBLIC_SENTRY_DSN` set and the `expo-updates` channel `preview` or `production`. Development builds never report.

**Release tags:** `release` = `com.supernovatravel.app@{version}+{build}`; `dist` = build; `environment` = channel.

**Secrets:** `SENTRY_AUTH_TOKEN` lives only in EAS secrets. It's never in the repo, never printed and never in `.env.local`.

**Funnel data:**
- `funnel/{uid}` is server-only; rules deny every client read and write. `deleteAccount` deletes it.
- Each field is written once, and the first value wins.
- The callable steps are only `tabs` and `paywall`. `PAYWALL_FROM` = `screen` | `hosted`.
- RevenueCat events from the `SANDBOX` environment never count.

**Report and backfill:** both read-only except for the backfill's `funnelPatch` writes; the backfill has `--dry-run`. The report excludes `isEditorial` accounts, the App Review demo account (`appreview@galaxielabs.space`) and the owner's account unless `--include-owner`.

**Release:** this is native, so it needs a store build and the version → **1.2.3**. Deploys, builds and store forms only with the owner's OK.

**UI:** follows CLAUDE.md. The one new UI is the hidden test-crash confirmation in Settings → About.

## Review Focus

1. **A crash report never carries an email, an invite/calendar/wallet link token or an import address**, whether it's in the error text, a URL or a breadcrumb. Pinned in Task 4 (`scrubs every secret-bearing pattern`).
2. **Development builds and builds without a DSN never send anything.** Pinned in Task 4 (`disabled in development or without a DSN`).
3. **A second paywall view, second trip or second invite never moves the first date.** Pinned in Task 1 (`first value wins`).
4. **A refund, expiration, cancellation, sandbox purchase, or renewal without a trial is never counted** as trial, paid or converted. Pinned in Task 1 (`revenueCatMilestone ignores…`).
5. **Test accounts never appear in the funnel report**, and an account without `signedUpAt` (deleted mid-flight) doesn't break it. Pinned in Task 3 (`excludes test accounts`, `skips rows without a sign-up`).

---

### Task 1: Funnel rules (pure, server)

**Files:**
- Create: `functions/src/funnel.ts`
- Test: `__tests__/functions/funnel.test.ts`

**Interfaces:**
- Produces:
  - `export type FunnelDoc = { signedUpAt?: number; platform?: 'ios'|'android'|'unknown'; method?: 'password'|'google'|'apple'|'unknown'; tabsAt?: number; firstTripAt?: number; firstTripKind?: TripKind; invitedAt?: number; paywallAt?: number; paywallFrom?: PaywallFrom; trialAt?: number; paidAt?: number; convertedAt?: number }`
  - `export type TripKind = 'ai'|'manual'|'photos'|'copy'`
  - `export type PaywallFrom = 'screen'|'hosted'`
  - `export const CALLABLE_STEPS = ['tabs','paywall'] as const`
  - `export const PAYWALL_FROM: PaywallFrom[]`
  - `export function funnelPatch(existing: FunnelDoc | undefined, fields: FunnelDoc): FunnelDoc | null` (only keys not already set; null when nothing is new)
  - `export function firstTripKind(trip: Record<string, unknown>): TripKind`
  - `export function revenueCatMilestone(e: { type: string; period_type?: string | null; environment?: string; entitlement_ids?: string[] | null }, existing: FunnelDoc | undefined, atMs: number): FunnelDoc | null`
  - `export function callableFields(data: unknown, nowMs: number): FunnelDoc | null` (validates the `funnelStep` payload)

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/functions/funnel.test.ts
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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/functions/funnel.test.ts`
Expected: FAIL (cannot find module).

- [ ] **Step 3: Implement**

```ts
// functions/src/funnel.ts
/**
 * Funnel milestones (spec docs/superpowers/specs/2026-12-17-crash-reporting-and-funnel-design.md): one server-only
 * funnel/{uid} per account, each step stamped once (first value wins). Pure — no firebase-admin.
 */
export type TripKind = 'ai' | 'manual' | 'photos' | 'copy';
export type PaywallFrom = 'screen' | 'hosted';
export type FunnelDoc = {
  signedUpAt?: number; platform?: 'ios' | 'android' | 'unknown'; method?: 'password' | 'google' | 'apple' | 'unknown';
  tabsAt?: number; firstTripAt?: number; firstTripKind?: TripKind; invitedAt?: number;
  paywallAt?: number; paywallFrom?: PaywallFrom; trialAt?: number; paidAt?: number; convertedAt?: number;
};

export const CALLABLE_STEPS = ['tabs', 'paywall'] as const;
export const PAYWALL_FROM: PaywallFrom[] = ['screen', 'hosted'];
const PRO = 'supernova_pro';

export function funnelPatch(existing: FunnelDoc | undefined, fields: FunnelDoc): FunnelDoc | null {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (v === undefined) continue;
    if ((existing as Record<string, unknown> | undefined)?.[k] !== undefined) continue;
    out[k] = v;
  }
  return Object.keys(out).length ? (out as FunnelDoc) : null;
}

export function firstTripKind(trip: Record<string, unknown>): TripKind {
  if (trip.copiedFrom) return 'copy';
  if (trip.source === 'photos') return 'photos';
  if (trip.isAiGenerated === true) return 'ai';
  return 'manual';
}

export function revenueCatMilestone(
  e: { type: string; period_type?: string | null; environment?: string; entitlement_ids?: string[] | null },
  existing: FunnelDoc | undefined, atMs: number,
): FunnelDoc | null {
  if (e.environment === 'SANDBOX') return null; // App Review and test purchases never count
  if (!(e.entitlement_ids ?? []).includes(PRO)) return null;
  let fields: FunnelDoc = {};
  if (e.type === 'INITIAL_PURCHASE') fields = e.period_type === 'TRIAL' ? { trialAt: atMs } : { paidAt: atMs };
  else if (e.type === 'NON_RENEWING_PURCHASE') fields = { paidAt: atMs };
  else if (e.type === 'RENEWAL' && existing?.trialAt !== undefined) fields = { paidAt: atMs, convertedAt: atMs };
  else return null;
  return funnelPatch(existing, fields);
}

export function callableFields(data: unknown, nowMs: number): FunnelDoc | null {
  const d = data as { step?: unknown; from?: unknown; platform?: unknown; method?: unknown } | null;
  if (!d || typeof d.step !== 'string') return null;
  if (d.step === 'tabs') {
    const platform = d.platform === 'ios' || d.platform === 'android' ? d.platform : 'unknown';
    const method = d.method === 'password' || d.method === 'google' || d.method === 'apple' ? d.method : 'unknown';
    return { tabsAt: nowMs, platform, method };
  }
  if (d.step === 'paywall') {
    return PAYWALL_FROM.includes(d.from as PaywallFrom) ? { paywallAt: nowMs, paywallFrom: d.from as PaywallFrom } : null;
  }
  return null;
}
```

- [ ] **Step 4: Run tests, commit**

Run: `npx jest __tests__/functions/funnel.test.ts`
Expected: PASS.

```bash
git add functions/src/funnel.ts __tests__/functions/funnel.test.ts
git commit -m "feat(funnel): first-write-wins milestones, trip kind, RevenueCat milestones, callable validation (pure)"
```

---

### Task 2: Funnel on the server (triggers, callable, existing functions, rules, deletion)

**Files:**
- Create: `functions/src/funnelFunctions.ts`
- Modify:
  - `functions/src/index.ts` (exports);
  - `functions/src/syncTier.ts` (after a successful `applyTier`);
  - `functions/src/tripInvites.ts` (`inviteToTrip`, after the invite is written);
  - `functions/src/tripInviteLinkFunctions.ts` (`createTripInviteLink`, after its transaction);
  - `functions/src/deleteAccount.ts` (delete `funnel/{uid}`);
  - `firestore.rules` (deny `funnel`).

**Interfaces:**
- Consumes: Task 1 (`funnelPatch`, `firstTripKind`, `revenueCatMilestone`, `callableFields`, `FunnelDoc`).
- Produces:
  - `export async function stampFunnel(uid: string, fields: FunnelDoc): Promise<void>` (never throws; logs on failure)
  - callable `funnelStep`
  - triggers `onUserCreatedFunnel`, `onTripCreatedFunnel`

- [ ] **Step 1: `functions/src/funnelFunctions.ts`**

```ts
/**
 * Funnel wiring (spec 2026-12-17): stampFunnel writes first-time milestones to server-only funnel/{uid} in a
 * transaction; triggers stamp sign-up and first trip; funnelStep takes the two phone-only steps. Never throws into
 * the caller — a funnel failure must never break sign-up, trips, invites or purchases.
 */
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { onDocumentCreated } from 'firebase-functions/v2/firestore';
import { callableFields, firstTripKind, funnelPatch, type FunnelDoc } from './funnel';

const db = () => admin.firestore();

export async function stampFunnel(uid: string, fields: FunnelDoc): Promise<void> {
  try {
    const ref = db().doc(`funnel/${uid}`);
    await db().runTransaction(async (tx) => {
      const patch = funnelPatch((await tx.get(ref)).data() as FunnelDoc | undefined, fields);
      if (patch) tx.set(ref, patch, { merge: true });
    });
  } catch (err) {
    console.warn('stampFunnel failed', { uid, err: String(err).slice(0, 160) });
  }
}

export const funnelStep = onCall({ region: 'us-central1' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Sign in first');
  const fields = callableFields(req.data, Date.now());
  if (!fields) throw new HttpsError('invalid-argument', 'Unknown step');
  await stampFunnel(req.auth.uid, fields);
  return { ok: true };
});

export const onUserCreatedFunnel = onDocumentCreated({ document: 'users/{uid}', region: 'us-central1' }, async (event) => {
  const data = event.data?.data() ?? {};
  const created = (data.createdAt as admin.firestore.Timestamp | undefined)?.toMillis?.() ?? Date.now();
  await stampFunnel(event.params.uid, { signedUpAt: created });
});

export const onTripCreatedFunnel = onDocumentCreated({ document: 'trips/{tripId}', region: 'us-central1' }, async (event) => {
  const trip = event.data?.data() ?? {};
  const uid = typeof trip.authorUid === 'string' ? trip.authorUid : null;
  if (!uid || trip.isEditorial === true) return;
  await stampFunnel(uid, { firstTripAt: Date.now(), firstTripKind: firstTripKind(trip) });
});
```

Before writing, check how the codebase declares document triggers (`grep -n "onDocumentCreated(" functions/src/*.ts | head -3`). If others pass a bare path string and rely on a global region, match that form and ledger a Ruling.

- [ ] **Step 2: Wire the existing functions**

**`functions/src/index.ts`:** add `export { funnelStep, onUserCreatedFunnel, onTripCreatedFunnel } from './funnelFunctions';`.

**`functions/src/syncTier.ts`:**
- Right after `const result = await applyTier(...)`, and after the `'no-user'` early return (so only once the user exists), add:

```ts
      const milestone = await (async () => {
        const snap = await admin.firestore().doc(`funnel/${uid}`).get();
        return revenueCatMilestone(event as RevenueCatEvent & { period_type?: string }, snap.data() as FunnelDoc | undefined, event.event_timestamp_ms ?? Date.now());
      })().catch(() => null);
      if (milestone) await stampFunnel(uid as string, milestone);
```

- Imports: `revenueCatMilestone`, `FunnelDoc` from `./funnel`, and `stampFunnel` from `./funnelFunctions`. Check how `admin` is imported in `syncTier.ts` and reuse it.
- Add `period_type?: string | null;` to `RevenueCatEvent` in `functions/src/tierEvents.ts`.

**`functions/src/tripInvites.ts` (`inviteToTrip`):** where the new pending invite is written (after `inviteRef.set(...)`), add `await stampFunnel(inviterUid, { invitedAt: Date.now() });`.

**`functions/src/tripInviteLinkFunctions.ts` (`createTripInviteLink`):** after the `runTransaction` succeeds, add `await stampFunnel(uid, { invitedAt: now });`.

**`functions/src/deleteAccount.ts`:** next to the `calendarFeeds` cleanup (around line 169), add `await db.doc(\`funnel/${uid}\`).delete().catch(() => undefined);`. Use the local `db` variable that function already has.

**`firestore.rules`:** inside `match /databases/{database}/documents {`, beside the other server-only collections, add:

```
    // Funnel milestones (functions/src/funnelFunctions.ts): server-only, first-party analytics.
    match /funnel/{uid} {
      allow read, write: if false;
    }
```

- [ ] **Step 3: Build and run the related tests**

Run: `(cd functions && npm run build 2>&1 | tail -3) && npx jest __tests__/functions/funnel.test.ts __tests__/functions/tierEvents.test.ts`
Expected: build OK; PASS.

- [ ] **Step 4: Commit**

```bash
git add functions/src/funnelFunctions.ts functions/src/index.ts functions/src/syncTier.ts functions/src/tierEvents.ts functions/src/tripInvites.ts functions/src/tripInviteLinkFunctions.ts functions/src/deleteAccount.ts firestore.rules
git commit -m "feat(funnel): stamp sign-up, first trip, invites and RevenueCat milestones; funnelStep callable; server-only rules; deleted with the account"
```

---

### Task 3: The report and the backfill

**Files:**
- Create: `scripts/lib/funnelReport.mjs` (pure), `scripts/funnel-report.mjs`, `scripts/backfill-funnel.mjs`
- Test: `__tests__/scripts/funnelReport.test.ts`

**Interfaces:**
- Consumes: Task 1's `FunnelDoc` shape (fields by name).
- Produces:
  - `export function weekKey(ms)` (`YYYY-MM-DD` of the Monday, UTC)
  - `export function funnelRows(docs: { uid: string; data: FunnelDoc }[], exclude: Set<string>, nowMs: number, weeks: number): { week: string; platform: string; signedUp: number; tabs: number; firstTrip: number; invited: number; paywall: number; trial: number; paid: number; converted: number; medianDaysToTrip: number | null }[]` (newest week first, with an `all` platform row per week)
  - `export function formatReport(rows): string`

- [ ] **Step 1: Write the failing tests**

Check how other tests import `.mjs` from `scripts/` (`ls __tests__/scripts 2>/dev/null; grep -rln "scripts/lib" __tests__ | head -2`). If none exist and Jest can't load `.mjs`, write the pure module as `scripts/lib/funnelReport.ts`, have the `.mjs` scripts import the built copy, or duplicate it as `.cjs`. Ledger a Ruling.

```ts
// __tests__/scripts/funnelReport.test.ts
import { weekKey, funnelRows } from '../../scripts/lib/funnelReport.mjs';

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
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx jest __tests__/scripts/funnelReport.test.ts`
Expected: FAIL (cannot find module).

- [ ] **Step 3: Implement**

```js
// scripts/lib/funnelReport.mjs
/** Funnel report rules (spec 2026-12-17). Pure. */
const DAY = 86_400_000;
const STEPS = [['tabs', 'tabsAt'], ['firstTrip', 'firstTripAt'], ['invited', 'invitedAt'], ['paywall', 'paywallAt'], ['trial', 'trialAt'], ['paid', 'paidAt'], ['converted', 'convertedAt']];

export function weekKey(ms) {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

const median = (xs) => {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export function funnelRows(docs, exclude, nowMs, weeks) {
  const oldest = weekKey(nowMs - (weeks - 1) * 7 * DAY);
  const groups = new Map();
  for (const { uid, data } of docs) {
    if (exclude.has(uid) || typeof data.signedUpAt !== 'number') continue;
    const week = weekKey(data.signedUpAt);
    if (week < oldest) continue;
    for (const platform of [data.platform ?? 'unknown', 'all']) {
      const key = `${week}|${platform}`;
      if (!groups.has(key)) groups.set(key, { week, platform, signedUp: 0, ...Object.fromEntries(STEPS.map(([n]) => [n, 0])), days: [] });
      const g = groups.get(key);
      g.signedUp++;
      for (const [name, field] of STEPS) if (typeof data[field] === 'number') g[name]++;
      if (typeof data.firstTripAt === 'number') g.days.push(Math.round((data.firstTripAt - data.signedUpAt) / DAY * 10) / 10);
    }
  }
  return [...groups.values()]
    .map(({ days, ...g }) => ({ ...g, medianDaysToTrip: median(days) }))
    .sort((a, b) => (a.week === b.week ? (a.platform === 'all' ? 1 : b.platform === 'all' ? -1 : a.platform.localeCompare(b.platform)) : b.week.localeCompare(a.week)));
}

export function formatReport(rows) {
  const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '–');
  const head = 'week        platform  signups  tabs   trip   invite paywall trial  paid   conv   days→trip';
  const lines = rows.map((r) => [r.week, r.platform.padEnd(8), String(r.signedUp).padStart(7),
    ...['tabs', 'firstTrip', 'invited', 'paywall', 'trial', 'paid', 'converted'].map((k) => `${r[k]} ${pct(r[k], r.signedUp)}`.padStart(7)),
    r.medianDaysToTrip === null ? '–' : String(r.medianDaysToTrip)].join(' '));
  return [head, ...lines].join('\n');
}
```

**`scripts/funnel-report.mjs`:**
- Admin SDK with `~/.config/supernova/service-account.json`, the same pattern as `scripts/backfill-leg-modes.mjs`. Read that file's top 15 lines and copy its init.
- Reads all `funnel/*` docs.
- Builds `exclude` from:
  - `users` where `isEditorial == true`;
  - the uid of `appreview@galaxielabs.space`, via `admin.auth().getUserByEmail`;
  - unless `--include-owner`, the uid of `olsen.mark85@gmail.com`.
- `--weeks N` defaults to 4.
- Prints `formatReport(funnelRows(...))`. Read-only.

**`scripts/backfill-funnel.mjs [--dry-run]`:**
- For each `users/*` doc: `signedUpAt` = `createdAt.toMillis()`.
- Earliest own non-editorial trip (`trips` where `authorUid == uid`, ordered by `createdAt`, limit 1): `firstTripAt` + `firstTripKind`, using the same rules as `firstTripKind`. Import from `functions/lib/funnel.js` after a build, as other scripts import from `functions/lib` (`grep -rn "functions/lib" scripts | head -2`).
- Writes through a transaction applying `funnelPatch`.
- Prints counts; with `--dry-run`, writes nothing.

- [ ] **Step 4: Run tests, commit**

Run: `npx jest __tests__/scripts/funnelReport.test.ts`
Expected: PASS.

```bash
git add scripts/lib/funnelReport.mjs scripts/funnel-report.mjs scripts/backfill-funnel.mjs __tests__/scripts/funnelReport.test.ts
git commit -m "feat(funnel): weekly cohort report and backfill scripts"
```

---

### Task 4: Crash reporting rules (pure)

**Files:**
- Create: `utils/crashScrub.ts`, `utils/crashReporting.ts`
- Test: `__tests__/utils/crashScrub.test.ts`, `__tests__/utils/crashReporting.test.ts`

**Interfaces:**
- Produces:
  - `export function scrubText(s: string): string`
  - `export function scrubEvent<T extends Record<string, any>>(event: T): T`
  - `export function scrubBreadcrumb<T extends { category?: string; message?: string; data?: Record<string, unknown> }>(b: T): T | null`
  - `export function sentryOptions(env: { dsn?: string | null; channel?: string | null; version?: string | null; build?: string | null }): { enabled: boolean; dsn?: string; environment: string; release?: string; dist?: string; sendDefaultPii: false; tracesSampleRate: 0; profilesSampleRate: 0; enableAutoSessionTracking: true; attachScreenshot: false; attachViewHierarchy: false }`
  - `export async function crashUserId(uid: string, sha256Hex: (s: string) => Promise<string>): Promise<string>`

- [ ] **Step 1: Write the failing tests**

```ts
// __tests__/utils/crashScrub.test.ts
import { scrubText, scrubEvent, scrubBreadcrumb } from '@/utils/crashScrub';

describe('scrubText', () => {
  it('scrubs every secret-bearing pattern', () => {
    expect(scrubText('mail olsen.mark85@gmail.com now')).toBe('mail [email] now');
    expect(scrubText('https://supernova-a2125.web.app/join/abcd1234efgh5678?x=1')).toBe('https://supernova-a2125.web.app/join/[token]');
    expect(scrubText('GET https://supernova-a2125.web.app/cal/abcdefabcdefabcdefabcdef')).toBe('GET https://supernova-a2125.web.app/cal/[token]');
    expect(scrubText('https://supernova-a2125.web.app/wallet/apple/eyJhbGciOi.pkpass')).toBe('https://supernova-a2125.web.app/wallet/apple/[token]');
    expect(scrubText('forward to k3j9x0a1b2@supernovatravel.xyz')).toBe('forward to [import-address]');
    expect(scrubText('https://maps.example.com/p?key=AIzaSECRET&q=x')).toBe('https://maps.example.com/p');
  });
  it('caps long strings at 500 characters', () => {
    expect(scrubText('x'.repeat(900))).toHaveLength(500);
  });
});

describe('scrubEvent', () => {
  it('scrubs messages, exception values, request URLs, tags and extra', () => {
    const e = scrubEvent({
      message: 'failed for a@b.co',
      exception: { values: [{ value: 'open /join/zzz111yyy222xxx3 failed' }] },
      request: { url: 'https://x.y/z?token=1' },
      tags: { note: 'c@d.ee' },
      extra: { url: 'https://supernova-a2125.web.app/cal/aaaaaaaaaaaaaaaaaaaaaaaa' },
      user: { id: 'abc', email: 'leak@x.com', ip_address: '1.2.3.4' },
    });
    expect(e.message).toBe('failed for [email]');
    expect(e.exception.values[0].value).toBe('open /join/[token] failed');
    expect(e.request.url).toBe('https://x.y/z');
    expect(e.tags.note).toBe('[email]');
    expect(e.extra.url).toBe('https://supernova-a2125.web.app/cal/[token]');
    expect(e.user).toEqual({ id: 'abc' });
  });
});

describe('scrubBreadcrumb', () => {
  it('drops console and typed-text breadcrumbs, keeps route patterns without values', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'hi' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'ui.input', message: 'typed' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'navigation', data: { from: '/trip/abc', to: '/trip/[id]', params: { id: 'abc' } } }))
      .toEqual({ category: 'navigation', data: { from: '/trip/abc', to: '/trip/[id]' } });
    expect(scrubBreadcrumb({ category: 'http', data: { url: 'https://a.b/c?d=e' } })).toEqual({ category: 'http', data: { url: 'https://a.b/c' } });
  });
});
```

```ts
// __tests__/utils/crashReporting.test.ts
import { createHash } from 'crypto';
import { sentryOptions, crashUserId } from '@/utils/crashReporting';

describe('sentryOptions', () => {
  it('disabled in development or without a DSN', () => {
    expect(sentryOptions({ dsn: null, channel: 'production', version: '1.2.3', build: '83' }).enabled).toBe(false);
    expect(sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: 'development', version: '1.2.3', build: '83' }).enabled).toBe(false);
    expect(sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: null, version: '1.2.3', build: '83' }).enabled).toBe(false);
  });
  it('production and preview report, tagged by release and build, with nothing personal and no tracing', () => {
    const o = sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: 'production', version: '1.2.3', build: '83' });
    expect(o).toMatchObject({
      enabled: true, environment: 'production', release: 'com.supernovatravel.app@1.2.3+83', dist: '83',
      sendDefaultPii: false, tracesSampleRate: 0, profilesSampleRate: 0, enableAutoSessionTracking: true,
      attachScreenshot: false, attachViewHierarchy: false,
    });
    expect(sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: 'preview', version: '1.2.3', build: '83' }).enabled).toBe(true);
  });
});

describe('crashUserId', () => {
  const sha = async (s: string) => createHash('sha256').update(s).digest('hex');
  it('is a stable 16-hex code, never the uid itself', async () => {
    const a = await crashUserId('Dsmjg2lLzcVJfyRvPkv6bQyjRgS2', sha);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(await crashUserId('Dsmjg2lLzcVJfyRvPkv6bQyjRgS2', sha));
    expect(a).not.toContain('Dsmjg');
    expect(a).toBe((await sha('supernova:Dsmjg2lLzcVJfyRvPkv6bQyjRgS2')).slice(0, 16));
  });
});
```

- [ ] **Step 2: Run to verify they fail**

Run: `npx jest __tests__/utils/crashScrub.test.ts __tests__/utils/crashReporting.test.ts`
Expected: FAIL (cannot find module).

- [ ] **Step 3: Implement**

```ts
// utils/crashScrub.ts
/**
 * What may leave the phone in a crash report (spec 2026-12-17): no emails, no link tokens, no import addresses,
 * no query strings, no console or typed-text breadcrumbs, nothing longer than 500 characters. Pure.
 */
const MAX = 500;
const EMAIL_IMPORT = /\b[a-z0-9]{6,}@supernovatravel\.xyz\b/gi;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const TOKEN_PATHS = /\/(join|cal|wallet\/apple)\/[^\s/?#"']+/g;
const QUERY = /(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g;

export function scrubText(s: string): string {
  return s
    .replace(EMAIL_IMPORT, '[import-address]')
    .replace(EMAIL, '[email]')
    .replace(QUERY, '$1')
    .replace(TOKEN_PATHS, (_m, p: string) => `/${p}/[token]`)
    .slice(0, MAX);
}

function scrubValue(v: unknown): unknown {
  if (typeof v === 'string') return scrubText(v);
  if (Array.isArray(v)) return v.map(scrubValue);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v as Record<string, unknown>).map(([k, x]) => [k, scrubValue(x)]));
  return v;
}

export function scrubEvent<T extends Record<string, any>>(event: T): T {
  const e: Record<string, any> = { ...event };
  if (typeof e.message === 'string') e.message = scrubText(e.message);
  if (e.exception?.values) e.exception = { ...e.exception, values: e.exception.values.map((x: any) => ({ ...x, value: typeof x.value === 'string' ? scrubText(x.value) : x.value })) };
  if (e.request?.url) e.request = { ...e.request, url: scrubText(e.request.url) };
  if (e.tags) e.tags = scrubValue(e.tags);
  if (e.extra) e.extra = scrubValue(e.extra);
  if (e.contexts) e.contexts = scrubValue(e.contexts);
  if (e.user) e.user = e.user.id ? { id: e.user.id } : undefined;
  return e as T;
}

export function scrubBreadcrumb<T extends { category?: string; message?: string; data?: Record<string, unknown> }>(b: T): T | null {
  if (b.category === 'console' || b.category === 'ui.input') return null;
  const out: Record<string, any> = { ...b };
  if (typeof out.message === 'string') out.message = scrubText(out.message);
  if (out.data) {
    const { params: _params, ...rest } = out.data;
    out.data = scrubValue(rest);
  }
  return out as T;
}
```

```ts
// utils/crashReporting.ts
/** Sentry's options and the coded user id (spec 2026-12-17). Pure: the native SDK is wired in services/crashReporting. */
const REPORTING_CHANNELS = new Set(['production', 'preview']);

export function sentryOptions(env: { dsn?: string | null; channel?: string | null; version?: string | null; build?: string | null }) {
  const enabled = !!env.dsn && !!env.channel && REPORTING_CHANNELS.has(env.channel);
  return {
    enabled,
    ...(env.dsn ? { dsn: env.dsn } : {}),
    environment: env.channel ?? 'development',
    ...(env.version ? { release: `com.supernovatravel.app@${env.version}+${env.build ?? '0'}` } : {}),
    ...(env.build ? { dist: env.build } : {}),
    sendDefaultPii: false as const,
    tracesSampleRate: 0 as const,
    profilesSampleRate: 0 as const,
    enableAutoSessionTracking: true as const,
    attachScreenshot: false as const,
    attachViewHierarchy: false as const,
  };
}

export async function crashUserId(uid: string, sha256Hex: (s: string) => Promise<string>): Promise<string> {
  return (await sha256Hex(`supernova:${uid}`)).slice(0, 16);
}
```

- [ ] **Step 4: Run tests, commit**

Run: `npx jest __tests__/utils/crashScrub.test.ts __tests__/utils/crashReporting.test.ts`
Expected: PASS.

```bash
git add utils/crashScrub.ts utils/crashReporting.ts __tests__/utils/crashScrub.test.ts __tests__/utils/crashReporting.test.ts
git commit -m "feat(crash): scrubber, Sentry options and coded user id (pure)"
```

---

### Task 5: Sentry in the app

**Files:**
- Modify: `package.json`, `package-lock.json` (`npx expo install @sentry/react-native`)
- Modify: `app.json` (plugin, version 1.2.3)
- Create: `metro.config.js`
- Create: `services/crashReporting.ts`
- Modify: `app/_layout.tsx` (init first, `Sentry.wrap`, navigation registration, user id on auth change)
- Modify: `app/settings/index.tsx` (long-press version → test crash)
- Modify: `.env.local.example` (add `EXPO_PUBLIC_SENTRY_DSN=`)
- Test: `__tests__/utils/appConfigSentry.test.ts`

**Interfaces:**
- Consumes: Task 4 (`sentryOptions`, `scrubEvent`, `scrubBreadcrumb`, `crashUserId`).
- Produces:
  - `export function initCrashReporting(): void`
  - `export async function setCrashUser(uid: string | null): Promise<void>`
  - `export function sendTestCrash(kind: 'js' | 'native'): void`
  - `export const navigationIntegration` (for `registerNavigationContainer`)
  - `export const wrapRoot: <P>(C: React.ComponentType<P>) => React.ComponentType<P>`

- [ ] **Step 1: Install and configure**

Run: `npx expo install @sentry/react-native`
Expected: a 7.x version is added.

In `app.json`:
- `expo.version` → `1.2.3`.
- Add to `expo.plugins`: `["@sentry/react-native/expo", { "organization": "galaxie-labs", "project": "supernova", "url": "https://sentry.io/" }]`. The organization slug is a placeholder until the owner creates it. Use `galaxie-labs`; Task 7 updates it if the owner's slug differs, and the ledger records it.

Create `metro.config.js`:

```js
// Sentry wraps Metro so every bundle carries debug ids, which EAS uploads with its source maps (spec 2026-12-17).
const { getSentryExpoConfig } = require('@sentry/react-native/metro');

module.exports = getSentryExpoConfig(__dirname);
```

Add `EXPO_PUBLIC_SENTRY_DSN=` to `.env.local.example`, with a comment line above it: `# Sentry DSN (public; crash reports, preview/production builds only)`.

- [ ] **Step 2: Config test (failing first)**

```ts
// __tests__/utils/appConfigSentry.test.ts
import appJson from '../../app.json';

describe('Sentry config', () => {
  it('has the Sentry plugin with organization and project, and never an auth token in the repo', () => {
    const entry = (appJson.expo.plugins as unknown[]).find((p) => Array.isArray(p) && p[0] === '@sentry/react-native/expo') as [string, Record<string, unknown>];
    expect(entry).toBeDefined();
    expect(entry[1].project).toBe('supernova');
    expect(JSON.stringify(appJson)).not.toMatch(/sntrys_|authToken/);
  });
});
```

Run: `npx jest __tests__/utils/appConfigSentry.test.ts` before and after the app.json edit.
Expected: FAIL, then PASS. If the edit is already in, temporarily remove the plugin entry to watch it fail.

- [ ] **Step 3: `services/crashReporting.ts`**

```ts
import * as Sentry from '@sentry/react-native';
import * as Crypto from 'expo-crypto';
import * as Updates from 'expo-updates';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { crashUserId, sentryOptions } from '@/utils/crashReporting';
import { scrubBreadcrumb, scrubEvent } from '@/utils/crashScrub';

/**
 * Crash reporting (spec 2026-12-17): Sentry for native + JS crashes in preview/production builds only, scrubbed on
 * the phone (utils/crashScrub), no personal data, no tracing, no replay. initCrashReporting runs first in the root layout.
 */
export const navigationIntegration = Sentry.reactNavigationIntegration({ enableTimeToInitialDisplay: false });
let started = false;

export function initCrashReporting(): void {
  if (started) return;
  started = true;
  const opts = sentryOptions({
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? null,
    channel: Updates.channel ?? null,
    version: Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? null,
    build: Application.nativeBuildVersion ?? null,
  });
  if (!opts.enabled) return;
  Sentry.init({
    ...opts,
    integrations: [navigationIntegration],
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (b) => scrubBreadcrumb(b),
  });
}

export async function setCrashUser(uid: string | null): Promise<void> {
  try {
    if (!uid) { Sentry.setUser(null); return; }
    const id = await crashUserId(uid, (s) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, s));
    Sentry.setUser({ id });
  } catch {
    // Never let crash reporting break sign-in.
  }
}

export function sendTestCrash(kind: 'js' | 'native'): void {
  if (kind === 'native') Sentry.nativeCrash();
  else Sentry.captureException(new Error('Supernova test crash (Settings → About)'));
}

export const wrapRoot = Sentry.wrap;
```

Check the installed SDK's exports (`grep -n "export declare function nativeCrash\|reactNavigationIntegration\|export declare function wrap" node_modules/@sentry/react-native/dist/js/*.d.ts | head`). If `reactNavigationIntegration`'s option name differs, drop the option, and ledger it.

- [ ] **Step 4: Root layout**

In `app/_layout.tsx`:
- **Init:** add `import { initCrashReporting, navigationIntegration, setCrashUser, wrapRoot } from '@/services/crashReporting';` and call `initCrashReporting();` at module level, right after the imports, before any component code.
- **Root:** change the default export to `export default wrapRoot(RootLayout);`. Rename the existing default-exported function to `RootLayout` if it isn't already (`grep -n "export default function" app/_layout.tsx`).
- **Navigation:** inside the root component, add `const navRef = useNavigationContainerRef();` (from `expo-router`) and `useEffect(() => { if (navRef) navigationIntegration.registerNavigationContainer(navRef); }, [navRef]);`.
- **The user:** in the `onAuthStateChanged` listener, call `setCrashUser(firebaseUser.uid)` in the signed-in branch and `setCrashUser(null)` in the signed-out branch (`grep -n "onAuthStateChanged" -A30 app/_layout.tsx`).

- [ ] **Step 5: Hidden test crash (Settings → About)**

In `app/settings/index.tsx`, the Version row (line ~269):
- Give it an `onLongPress` if `SettingsRow` supports it (`grep -n "onLongPress\|interface SettingsRowProps" -A12 components/settings/SettingsRow.tsx`). If not, add an optional `onLongPress?: () => void` prop that `SettingsRow` passes to its `TouchableOpacity`.
- The handler, wrapped in `useCallback`:

```tsx
  const handleVersionLongPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert('Send a test crash report?', 'This checks that crash reports reach us. The app will close for the native test.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send a test error', onPress: () => sendTestCrash('js') },
      { text: 'Close the app (native)', style: 'destructive', onPress: () => sendTestCrash('native') },
    ]);
  }, []);
```

**Ruling (plan-level):** the test action is available in every build, hidden behind a long press and a confirmation, rather than only in preview builds as the spec says. TestFlight builds use the `production` profile, so a preview-only switch would hide it exactly where it's needed. A user can only crash their own app. Cost if wrong: none.

- [ ] **Step 6: Type-check, lint, the full suite, commit**

Run: `npx tsc --noEmit -p . 2>&1 | grep -E "_layout|crashReporting|settings/index|SettingsRow" | head`
Expected: none.

Run: `npx eslint app/_layout.tsx services/crashReporting.ts app/settings/index.tsx components/settings/SettingsRow.tsx metro.config.js 2>&1 | tail -3`
Expected: no new errors.

Run: `npx jest 2>&1 | tail -4`
Expected: all pass. If Jest fails on importing `@sentry/react-native` through a tested module, keep the tests on `utils/*` only, since services aren't unit-tested here.

```bash
git add package.json package-lock.json app.json metro.config.js services/crashReporting.ts app/_layout.tsx app/settings/index.tsx components/settings/SettingsRow.tsx .env.local.example __tests__/utils/appConfigSentry.test.ts
git commit -m "feat(crash): Sentry in preview/production builds — scrubbed, coded user id, navigation breadcrumbs, hidden test crash; version 1.2.3"
```

---

### Task 6: Funnel steps from the app

**Files:**
- Create: `services/funnel.ts`
- Modify: `app/(tabs)/_layout.tsx` (the `tabs` step), `app/paywall.tsx` (`paywall`, `screen`), `services/revenuecatUI.ts` (`paywall`, `hosted`)

**Interfaces:**
- Consumes: the callable `funnelStep` (Task 2).
- Produces: `export function recordFunnelStep(uid: string | null | undefined, step: 'tabs' | 'paywall', extra?: { from?: 'screen' | 'hosted' }): void` (fire-and-forget, once per account per step on this phone).

- [ ] **Step 1: `services/funnel.ts`**

```ts
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from 'firebase/functions';
import { auth, functions } from '@/services/firebase';

/** Funnel steps only the phone can see (spec 2026-12-17). Fire-and-forget; once per account per step on this phone. */
const sentKey = (uid: string, step: string) => `funnelSent:${uid}:${step}`;

function signInMethod(): 'password' | 'google' | 'apple' | 'unknown' {
  const p = auth.currentUser?.providerData?.[0]?.providerId;
  return p === 'password' ? 'password' : p === 'google.com' ? 'google' : p === 'apple.com' ? 'apple' : 'unknown';
}

export function recordFunnelStep(uid: string | null | undefined, step: 'tabs' | 'paywall', extra?: { from?: 'screen' | 'hosted' }): void {
  if (!uid) return;
  void (async () => {
    try {
      if (await AsyncStorage.getItem(sentKey(uid, step))) return;
      const data = step === 'tabs'
        ? { step, platform: Platform.OS === 'ios' || Platform.OS === 'android' ? Platform.OS : 'unknown', method: signInMethod() }
        : { step, from: extra?.from ?? 'screen' };
      await httpsCallable(functions, 'funnelStep')(data);
      await AsyncStorage.setItem(sentKey(uid, step), '1');
    } catch {
      // Quiet: the next time this step happens, it tries again.
    }
  })();
}
```

- [ ] **Step 2: Call sites**

**`app/(tabs)/_layout.tsx`:** beside `useCalendarAutoCheck();`, add

```tsx
  const funnelUid = useAuthStore((s) => s.user?.uid ?? null);
  useEffect(() => { recordFunnelStep(funnelUid, 'tabs'); }, [funnelUid]);
```

Import `recordFunnelStep` and, if missing, `useEffect` and `useAuthStore`.

**`app/paywall.tsx`:** inside `PaywallScreen`, add

```tsx
  const paywallUid = useAuthStore((s) => s.user?.uid ?? null);
  useEffect(() => { recordFunnelStep(paywallUid, 'paywall', { from: 'screen' }); }, [paywallUid]);
```

**`services/revenuecatUI.ts`:** in both `presentRemotePaywall` and `presentPaywallIfNeeded`, right after `if (!UI) return 'unavailable';`, add `recordFunnelStep(auth.currentUser?.uid, 'paywall', { from: 'hosted' });`. Import `auth` from `@/services/firebase` if it isn't already.

**A gap this leaves:** `presentPaywallIfNeeded` may not show a paywall when the person is already Pro, but counting it would be wrong. If the function returns early for Pro before presenting, place the call where the paywall is actually presented. Read the function's body first (`sed -n 80,110p services/revenuecatUI.ts`); if it can't be told apart, call only from `presentRemotePaywall` and ledger a Ruling.

- [ ] **Step 3: Type-check, lint, suite, commit**

Run: `npx tsc --noEmit -p . 2>&1 | grep -E "funnel|paywall|revenuecatUI|\(tabs\)/_layout" | head ; npx eslint services/funnel.ts app/paywall.tsx services/revenuecatUI.ts "app/(tabs)/_layout.tsx" 2>&1 | tail -3 ; npx jest 2>&1 | tail -4`
Expected: no type errors; no new lint errors; all tests pass.

```bash
git add services/funnel.ts "app/(tabs)/_layout.tsx" app/paywall.tsx services/revenuecatUI.ts
git commit -m "feat(funnel): the app records reaching the tabs and seeing a paywall (once per account)"
```

---

### Task 7: Disclosures, docs and the crash-user script

**Files:**
- Modify: `hosting/privacy.html`, `CLAUDE.md`
- Create: `scripts/crash-user.mjs`

- [ ] **Step 1: `scripts/crash-user.mjs <username|uid:UID>`**

- **Setup:** Admin SDK init, copied from `scripts/backfill-leg-modes.mjs`.
- **Lookup:** resolve the uid (a `uid:` prefix is taken as is; otherwise `users` where `username == arg`, which must be exactly one).
- **Print:** `createHash('sha256').update('supernova:' + uid).digest('hex').slice(0, 16)`, then `Search Sentry for user.id:<hash>`.
- **Read-only.**

- [ ] **Step 2: Privacy policy**

Run `grep -n "Calendar (Find my bookings" hosting/privacy.html` and add two list items after it:

```html
    <li><strong>Crash reports:</strong> when the app crashes or hits an error, it sends a report to Sentry, our crash-reporting provider: the error, the app version, your phone's model and operating system version, the screen you were on, and a coded account identifier (not your name or email). Email addresses and private links are removed on your phone before anything is sent. We use these reports only to fix bugs.</li>
    <li><strong>Main steps in the app:</strong> we record when your account first reaches a few main steps — signing up, making a first trip, inviting someone, seeing or starting a subscription — to understand where the app is hard to use. This stays in our own database, isn't shared or sold, and is deleted with your account.</li>
```

- [ ] **Step 3: CLAUDE.md**

- **Environment table:** add `EXPO_PUBLIC_SENTRY_DSN | client | Sentry crash reports (public DSN; preview/production builds only). **Optional** — unset, nothing is reported`, and `SENTRY_AUTH_TOKEN | EAS secret | Source-map upload during EAS builds; never in the repo`.
- **Cloud Functions list:** add a bullet after the "Ask Nova" bullet:

```
- **Crash reporting and funnel** (spec `docs/superpowers/specs/2026-12-17-crash-reporting-and-funnel-design.md`) — **Sentry** (`@sentry/react-native`, Expo plugin, `metro.config.js` `getSentryExpoConfig`; source maps uploaded by EAS with the `SENTRY_AUTH_TOKEN` secret): `services/crashReporting.ts` `initCrashReporting()` runs first in `app/_layout.tsx` (root wrapped, navigation registered), only in `preview`/`production` channels with `EXPO_PUBLIC_SENTRY_DSN` (`utils/crashReporting.ts` `sentryOptions`: no PII, no tracing, no replay, no screenshots); every event and breadcrumb goes through `utils/crashScrub.ts` (emails, link tokens, import addresses, query strings, console/input breadcrumbs, 500-char cap); user = SHA-256(`supernova:`+uid)[0..16] (`scripts/crash-user.mjs <username>` prints it). Settings → About: long-press the version for a test crash. Alerts: email on a new issue and on > 10 events/hour (set in Sentry). **Funnel**: server-only `funnel/{uid}` (pure `functions/src/funnel.ts`, wiring `funnelFunctions.ts` `stampFunnel`), each step stamped once — `signedUpAt` (`onUserCreatedFunnel`), `tabsAt` + platform + sign-in method and `paywallAt` + `paywallFrom` (callable `funnelStep` from `services/funnel.ts`), `firstTripAt` + kind (`onTripCreatedFunnel`), `invitedAt` (`inviteToTrip`, `createTripInviteLink`), `trialAt` / `paidAt` / `convertedAt` (`syncTier`, sandbox never counts). Report: `node scripts/funnel-report.mjs [--weeks N] [--include-owner]` (excludes editorial, App Review and owner accounts); backfill `node scripts/backfill-funnel.mjs [--dry-run]`. `deleteAccount` deletes `funnel/{uid}`
```

- [ ] **Step 4: Commit**

```bash
git add hosting/privacy.html CLAUDE.md scripts/crash-user.mjs
git commit -m "docs: crash reporting and funnel (privacy policy, CLAUDE.md); crash-user lookup script"
```

---

## Self-review notes

- **Spec coverage:**

  | Spec item | Task |
  |---|---|
  | SDK, plugin, Metro, source maps via the EAS secret, DSN env | 5 |
  | Options (enabled only in preview/production, release/dist, PII off, tracing off) | 4, 5 |
  | Root wrap and navigation | 5 |
  | User hash | 4, 5, 7 (lookup script) |
  | Scrubber | 4 |
  | Alerts and the owner's setup | release steps, not code |
  | Funnel fields and writers | 1, 2, 6 |
  | `funnelStep` | 1, 2 |
  | Report | 3 |
  | Backfill | 3 |
  | Privacy policy | 7 |
  | App Privacy / Data safety | at submission |
  | Test crash | 5 |
  | `deleteAccount` | 2 |
  | Rules | 2 |
  | Version 1.2.3 | 5 |
- **Ruling (plan-level): `signed_up_meta` was dropped as a separate step.** Platform and sign-in method ride on the `tabs` step instead.
  - Why: email, Google and Apple sign-ups reach the tabs through different screens (`sign-up.tsx`, `complete-profile.tsx`), so one call in the tabs layout covers all of them.
  - Cost if wrong: an account that signs up but never reaches the tabs has no platform in the report.
- **Ruling (plan-level): `PAYWALL_FROM` is `screen` | `hosted`.** The spec's "limit / settings / wallet" isn't known at the hosted paywall's call site. It can be added later.
- **Ruling (plan-level): the test crash is in every build, hidden.** See Task 5 Step 5.
