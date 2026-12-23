/**
 * The funnel report's rules (spec 2026-12-17): accounts grouped by sign-up week (Monday, UTC) and platform, with how
 * many reached each step and the median days to a first trip. Pure; used by scripts/funnel-report.mjs (via functions/lib).
 */
import type { FunnelDoc } from './funnel';

const DAY = 86_400_000;
const STEPS = [['referred', 'referredAt'], ['tabs', 'tabsAt'], ['firstTrip', 'firstTripAt'], ['invited', 'invitedAt'], ['paywall', 'paywallAt'],
  ['trial', 'trialAt'], ['paid', 'paidAt'], ['converted', 'convertedAt']] as const;
type StepName = typeof STEPS[number][0];
export type FunnelRow = { week: string; platform: string; signedUp: number; medianDaysToTrip: number | null } & Record<StepName, number>;

export function weekKey(ms: number): string {
  const d = new Date(ms);
  const day = (d.getUTCDay() + 6) % 7; // Monday = 0
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() - day)).toISOString().slice(0, 10);
}

function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b); const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export function funnelRows(docs: { uid: string; data: FunnelDoc }[], exclude: Set<string>, nowMs: number, weeks: number): FunnelRow[] {
  const oldest = weekKey(nowMs - (weeks - 1) * 7 * DAY);
  const groups = new Map<string, FunnelRow & { days: number[] }>();
  for (const { uid, data } of docs) {
    if (exclude.has(uid) || typeof data.signedUpAt !== 'number') continue;
    const week = weekKey(data.signedUpAt);
    if (week < oldest) continue;
    for (const platform of [data.platform ?? 'unknown', 'all']) {
      const key = `${week}|${platform}`;
      let g = groups.get(key);
      if (!g) {
        g = { week, platform, signedUp: 0, referred: 0, tabs: 0, firstTrip: 0, invited: 0, paywall: 0, trial: 0, paid: 0, converted: 0, medianDaysToTrip: null, days: [] };
        groups.set(key, g);
      }
      g.signedUp++;
      for (const [name, field] of STEPS) if (typeof data[field] === 'number') g[name]++;
      if (typeof data.firstTripAt === 'number') g.days.push(Math.round(((data.firstTripAt - data.signedUpAt) / DAY) * 10) / 10);
    }
  }
  const order = (p: string) => (p === 'all' ? 'zzz' : p);
  return [...groups.values()]
    .map(({ days, ...g }) => ({ ...g, medianDaysToTrip: median(days) }))
    .sort((a, b) => (a.week === b.week ? order(a.platform).localeCompare(order(b.platform)) : b.week.localeCompare(a.week)));
}

export function formatReport(rows: FunnelRow[]): string {
  const pct = (n: number, d: number) => (d ? `${Math.round((n / d) * 100)}%` : '-');
  const steps: StepName[] = ['referred', 'tabs', 'firstTrip', 'invited', 'paywall', 'trial', 'paid', 'converted'];
  const head = ['week      ', 'platform', 'signups', ...steps.map((s) => s.padStart(10)), 'days→trip'].join(' ');
  const lines = rows.map((r) => [r.week, r.platform.padEnd(8), String(r.signedUp).padStart(7),
    ...steps.map((k) => `${r[k]} ${pct(r[k], r.signedUp)}`.padStart(10)),
    r.medianDaysToTrip === null ? '-' : String(r.medianDaysToTrip)].join(' '));
  return [head, ...lines].join('\n');
}
