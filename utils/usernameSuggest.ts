/**
 * Username suggestions from the full name (first five minutes, 2026-12-22): sign-up fills the username in once the
 * name is entered, the plain form first, then numbered ones in case it's taken. Every candidate fits
 * USERNAME_PATTERN (services/usernames.ts: a–z, 0–9, dots, underscores, 3–20 characters). Pure.
 */
const MAX = 20;

export function suggestUsernames(fullName: string): string[] {
  const words = fullName
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/ł/g, 'l').replace(/ø/g, 'o').replace(/ß/g, 'ss')
    .split(/\s+/)
    .map((w) => w.replace(/[^a-z0-9]/g, ''))
    .filter(Boolean);
  if (!words.length) return [];
  let base = words.slice(0, 2).join('.');
  if (base.length < 3) base = `${base}.traveler`;
  base = base.slice(0, MAX - 1).replace(/\.+$/, '');
  return [base, ...[2, 3].map((n) => `${base.slice(0, MAX - String(n).length).replace(/\.+$/, '')}${n}`)];
}
