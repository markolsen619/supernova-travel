/**
 * What may leave the phone in a crash report (spec 2026-12-17): no emails, no link tokens, no import addresses,
 * no query strings, no console or typed-text breadcrumbs, nothing longer than 500 characters. Pure.
 */
const MAX = 500;
const EMAIL_IMPORT = /\b[a-z0-9]{6,}@supernovatravel\.xyz\b/gi;
const EMAIL = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const TOKEN_PATHS = /\/(join|cal|wallet\/apple)\/[^\s/?#"']+/g;
const QUERY = /(https?:\/\/[^\s?#"']+)[?#][^\s"']*/g;
// Firebase Storage object paths name the owner's uid (journal_photos%2F{uid}…).
const STORAGE_PATH = /\/o\/[^\s?#"']+/g;
// A bare query string (native network crumbs keep it apart from the URL): alt=media&token=…
const BARE_QUERY = /^[\w.%-]+=[^\s]*$/;

export function scrubText(s: string): string {
  if (BARE_QUERY.test(s.trim())) return '[query]';
  return s
    .replace(EMAIL_IMPORT, '[import-address]')
    .replace(EMAIL, '[email]')
    .replace(QUERY, '$1')
    .replace(TOKEN_PATHS, (_m, p: string) => `/${p}/[token]`)
    .replace(STORAGE_PATH, '/o/[path]')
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
  // Native breadcrumbs are merged into JS events before beforeSend (final review I1), so they're scrubbed here too.
  if (Array.isArray(e.breadcrumbs)) e.breadcrumbs = e.breadcrumbs.map((b: any) => scrubBreadcrumb(b)).filter(Boolean);
  return e as T;
}

export function scrubBreadcrumb<T extends { category?: string; message?: string; data?: Record<string, unknown> }>(b: T): T | null {
  if (b.category === 'console' || b.category === 'ui.input') return null;
  const out: Record<string, any> = { ...b };
  if (typeof out.message === 'string') out.message = scrubText(out.message);
  if (out.data) {
    const { params: _params, 'http.query': _q, 'http.fragment': _f, ...rest } = out.data;
    out.data = scrubValue(rest);
  }
  return out as T;
}
