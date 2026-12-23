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
  /** Joined through a friend's invite link (referral program, 2026-12-22). */
  referredAt?: number;
};

export const CALLABLE_STEPS = ['signed_up_meta', 'tabs', 'paywall'] as const;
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
  e: { type: string; period_type?: string | null; environment?: string; entitlement_ids?: string[] | null; store?: string },
  existing: FunnelDoc | undefined, atMs: number,
): FunnelDoc | null {
  if (e.environment === 'SANDBOX') return null; // App Review and test purchases never count
  if (e.period_type === 'PROMOTIONAL' || e.store === 'PROMOTIONAL') return null; // gifted Pro isn't a purchase (final review M1)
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
  const platform = d.platform === 'ios' || d.platform === 'android' ? d.platform : 'unknown';
  const method = d.method === 'password' || d.method === 'google' || d.method === 'apple' ? d.method : 'unknown';
  // As soon as the profile exists, so people who stop before the tabs still have a platform (final review I3).
  if (d.step === 'signed_up_meta') return { platform, method };
  if (d.step === 'tabs') return { tabsAt: nowMs, platform, method };
  if (d.step === 'paywall') {
    return PAYWALL_FROM.includes(d.from as PaywallFrom) ? { paywallAt: nowMs, paywallFrom: d.from as PaywallFrom } : null;
  }
  return null;
}

/** What a write should add (final review M4): nothing for an account that no longer exists, so no record outlives it. */
export function funnelWrite(existing: FunnelDoc | undefined, fields: FunnelDoc, userExists: boolean): FunnelDoc | null {
  return userExists ? funnelPatch(existing, fields) : null;
}
