// utils/importHistory.ts
/**
 * Smart import on the phone (spec 2026-12-11-getting-bookings-in-design.md): the "Updated from your email" line, the
 * change history with Undo, the email's suggestions for fields the person edited, and which fields an edit touched.
 * Pure. IMPORT_FIELD_LABELS mirrors functions/src/emailImport.ts FIELD_LABELS (separate TS projects).
 */
export interface ImportChange { field: string; from: unknown; to: unknown }
export interface ImportEntry { atMs: number; sentAtMs: number; source: 'email' | 'calendar'; changes: ImportChange[]; undone?: boolean }

export const IMPORT_FIELD_LABELS: Record<string, string> = {
  departureLocalTime: 'departure', arrivalLocalTime: 'arrival', departureTime: 'departure', arrivalTime: 'arrival',
  checkIn: 'check-in', checkOut: 'check-out', time: 'time', seat: 'seat', gate: 'gate', terminal: 'terminal',
  boardingGroup: 'boarding group', address: 'address', confirmationCode: 'confirmation code', fromPlace: 'from station',
  toPlace: 'to station', operator: 'operator', airline: 'airline', origin: 'origin', destination: 'destination',
  originCity: 'origin city', destinationCity: 'destination city', placeCity: 'city', localDate: 'date',
  placeCountryCode: 'country', originCountryCode: 'country',
};
const label = (f: string) => IMPORT_FIELD_LABELS[f] ?? f;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function shown(v: unknown): string {
  if (typeof v !== 'string') return String(v);
  if (/^\d{4}-\d{2}-\d{2}$/.test(v)) { const [, m, d] = v.split('-').map(Number); return `${MONTHS[m - 1]} ${d}`; }
  if (/^\d{4}-\d{2}-\d{2}T/.test(v)) return v.slice(11, 16);
  return v;
}

export function importedLine(b: { importHistory?: ImportEntry[] }): string | null {
  const e = b.importHistory?.[0];
  if (!e) return null;
  const d = new Date(e.atMs);
  return `Updated from your ${e.source === 'calendar' ? 'calendar' : 'email'} on ${MONTHS[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

export function changeLine(c: ImportChange): string {
  return c.from == null || c.from === '' ? `Added ${label(c.field)} ${shown(c.to)}` : `${cap(label(c.field))} ${shown(c.from)} → ${shown(c.to)}`;
}

export function undoPatch(b: { importHistory?: ImportEntry[]; userEdited?: string[] }, index: number): Record<string, unknown> | null {
  const hist = b.importHistory ?? [];
  const e = hist[index];
  if (!e || e.undone) return null;
  const patch: Record<string, unknown> = {};
  const reverted: string[] = [];
  for (const c of e.changes) {
    // Only a value this change still holds: a later email (or the person) may have changed it since (final review M7).
    if (norm((b as Record<string, unknown>)[c.field]) !== norm(c.to)) continue;
    patch[c.field] = c.from == null || c.from === '' ? null : c.from;
    reverted.push(c.field);
  }
  patch.importHistory = hist.map((h, i) => (i === index ? { ...h, undone: true } : h));
  // Undone means "keep mine": the next email suggests these fields instead of re-applying them.
  if (reverted.length) patch.userEdited = [...new Set([...(b.userEdited ?? []), ...reverted])];
  return patch;
}

export function suggestionRows(b: { importSuggestions?: Record<string, unknown> }): { field: string; label: string; value: string }[] {
  return Object.entries(b.importSuggestions ?? {}).map(([field, v]) => ({ field, label: label(field), value: shown(v) }));
}

const without = (s: Record<string, unknown> | undefined, field: string) => { const n = { ...(s ?? {}) }; delete n[field]; return n; };

export function applySuggestionPatch(b: { importSuggestions?: Record<string, unknown> }, field: string): Record<string, unknown> {
  return { [field]: b.importSuggestions?.[field], importSuggestions: without(b.importSuggestions, field) };
}

export function dismissSuggestionPatch(b: { importSuggestions?: Record<string, unknown> }, field: string): Record<string, unknown> {
  return { importSuggestions: without(b.importSuggestions, field) };
}

const norm = (v: unknown) => (v === undefined || v === null ? '' : String(v).trim());
const ISO_INSTANT = /^\d{4}-\d{2}-\d{2}T/;
/** Equal for an edit's purposes — an instant is equal however it's written (the form saves toISOString). */
function sameValue(a: unknown, b: unknown): boolean {
  if (norm(a) === norm(b)) return true;
  if (typeof a === 'string' && typeof b === 'string' && ISO_INSTANT.test(a) && ISO_INSTANT.test(b)) {
    const x = Date.parse(a); const y = Date.parse(b);
    return Number.isFinite(x) && x === y;
  }
  return false;
}

export function editedFields(existing: Record<string, unknown>, next: Record<string, unknown>, fields: string[]): string[] {
  return fields.filter((f) => !sameValue(existing[f], next[f]));
}
