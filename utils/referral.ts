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

/** Whether the Invite screen pitches the badge (final review I5): the server's paid flag, never the app's tier —
 *  a free month makes the tier 'pro' while the server still pays months. Unknown → only the badge proves paying. */
export function pitchIsPaid(a: { serverPaid: boolean | null | undefined; ambassador: boolean }): boolean {
  return typeof a.serverPaid === 'boolean' ? a.serverPaid : a.ambassador;
}

/** Loading, a failed load (offline / unavailable — say so, with Retry), or ready. */
export function inviteScreenState(a: { isLoading: boolean; isError: boolean; hasData: boolean }): 'loading' | 'error' | 'ready' {
  if (a.hasData) return 'ready';
  return a.isError && !a.isLoading ? 'error' : 'loading';
}
