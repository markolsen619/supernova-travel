/**
 * Referral program rules (spec docs/superpowers/specs/2026-12-22-referral-program-design.md): codes, who may claim,
 * what the sharer earns, and how free months stack. Pure — no firebase-admin.
 */
import { randomInt } from 'crypto';
import { PRO_ENTITLEMENT_ID, type RevenueCatSubscriber } from './tierEvents';

export const REFERRAL_ALPHABET = 'abcdefghijkmnpqrstuvwxyz23456789';
export const REFERRAL_MONTH_MS = 30 * 86_400_000;
export const REFERRAL_YEARLY_CAP = 6;
export const CLAIM_MAX_AGE_MS = 7 * 86_400_000;
const CODE_RE = new RegExp(`^[${REFERRAL_ALPHABET}]{8}$`);

/** Cryptographic randomness for codes (security review, 2026-12-22): Math.random's sequence can be predicted, which
 *  would let someone guess other people's links. */
export const secureRandom = (): number => randomInt(0, 2 ** 32) / 2 ** 32;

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

/**
 * What a claimReferral call does next (polish, 2026-12-23): a new claim, another try at a month that was recorded but
 * never delivered, or a refusal. The retry goes by the friend's own record, so it needs neither a young account nor
 * the code, which goes when the sharer deletes their account. `blocked` is against whoever invited them.
 */
export function claimStep(a: {
  accountAgeMs: number; selfUid: string; codeOwnerUid: string | null; blocked: boolean;
  existing: { friendGrantedAt?: unknown } | undefined;
}): 'claim' | 'retry' | 'not_new' | 'already' | 'invalid' {
  if (a.existing) {
    if (a.existing.friendGrantedAt) return 'already';
    return a.blocked ? 'invalid' : 'retry';
  }
  const decision = canClaim({ accountAgeMs: a.accountAgeMs, alreadyClaimed: false, selfUid: a.selfUid, referrerUid: a.codeOwnerUid, blocked: a.blocked });
  return decision === 'ok' ? 'claim' : decision;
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

export function rewardFor(a: { paid: boolean; earnedThisYear: { year: number; count: number } | null; nowYear: number; referrerExists?: boolean }): 'month' | 'ambassador' | 'capped' | 'none' {
  // A sharer who deleted their account earns nothing — rewarding would recreate their data (final review I3).
  if (a.referrerExists === false) return 'none';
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

/**
 * The end of the next free month (final review I1): stacked after the latest of the end we stored for the last
 * month we granted and what RevenueCat says now. The stored end is decided inside the transaction, so two friends'
 * trips at the same moment give two months back to back even though both read RevenueCat before either granted.
 */
export function monthGrantEnd(storedEndMs: number | null, rcPromoEndMs: number | null, nowMs: number): number {
  return stackedEndMs(Math.max(storedEndMs ?? 0, rcPromoEndMs ?? 0) || null, nowMs);
}

export function shouldReward(ref: { rewardedAt?: unknown } | undefined, trip: { isEditorial?: unknown }): boolean {
  return !!ref && ref.rewardedAt == null && trip.isEditorial !== true;
}

export function firstNameOf(full: unknown): string {
  const first = typeof full === 'string' ? full.trim().split(/\s+/)[0] : '';
  return first || 'A friend';
}

/** The inviter's first name for the friend's gift screen; null (a deleted account, no name) lets the app word it. */
export function inviterNameOf(profile: { fullName?: unknown; displayName?: unknown } | undefined): string | null {
  const full = profile?.fullName ?? profile?.displayName;
  return typeof full === 'string' && full.trim() ? firstNameOf(full) : null;
}

/** The sharer's notification when a friend's first trip is created. */
export function rewardNotice(reward: 'month' | 'ambassador' | 'capped', friendFirst: string): { title: string; body: string } {
  const body = {
    month: 'You earned a month of Pro.',
    ambassador: 'Thanks for spreading the word.',
    capped: "They count toward your total. You've earned this year's free months.",
  }[reward];
  return { title: `${friendFirst} made their first trip`, body };
}
