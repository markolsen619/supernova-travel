/**
 * Find my bookings — the server's pure rules (spec 2026-12-11 "Find my bookings"): what a request may hold, the prompt
 * that turns calendar events into bookings (the email importer's booking shape), and the daily run limit.
 */
export const CALENDAR_DAILY_RUNS = 3;
export const MAX_CALENDAR_BOOKINGS = 30;
const MAX_EVENTS = 60;

type Ev = { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null; notes: string | null };
const str = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export function validCalendarRequest(data: unknown): { runId: string; events: Ev[] } | null {
  const d = data as { runId?: unknown; events?: unknown } | null;
  if (!d || typeof d.runId !== 'string' || !/^[A-Za-z0-9_-]{8,40}$/.test(d.runId)) return null;
  if (!Array.isArray(d.events) || d.events.length === 0 || d.events.length > MAX_EVENTS) return null;
  const events: Ev[] = [];
  for (const raw of d.events as Record<string, unknown>[]) {
    const id = str(raw?.id, 200); const title = str(raw?.title, 300); const start = str(raw?.start, 40); const end = str(raw?.end, 40);
    if (!id || !title || !start || !end) continue; // one odd event never spoils the run (final review M2)
    events.push({ id, title, start, end, allDay: raw.allDay === true, location: str(raw.location, 300), notes: str(raw.notes, 2000) });
  }
  return events.length ? { runId: d.runId, events } : null;
}

export function calendarEventsText(events: Ev[]): string {
  return events.map((e, i) => [
    `EVENT ${i + 1} (eventId ${e.id})`, `Title: ${e.title}`, `Starts: ${e.start}${e.allDay ? ' (all day)' : ''}`, `Ends: ${e.end}`,
    e.location ? `Location: ${e.location}` : null, e.notes ? `Notes: ${e.notes}` : null,
  ].filter(Boolean).join('\n')).join('\n\n');
}

export function calendarPrompt(base: string): string {
  return `${base}

These are calendar events from the traveler's phone (Gmail and Apple Mail add bookings to the calendar). Each event that is
a real travel booking — a flight, train, bus, ferry, hotel or rental stay, car rental, restaurant or activity reservation —
becomes one entry in the formats above. Return {"bookings": [ ... ]}, at most ${MAX_CALENDAR_BOOKINGS}. Skip anything that isn't
a booking (birthdays, meetings, holidays, reminders). Never invent a confirmation code, seat or time the event doesn't show.
Several events can be about one booking (a hotel's check-in and check-out, or the same booking in two calendars): return
one entry for one booking. Skip events marked cancelled or canceled.
Every entry is "emailKind": "confirmation".`;
}

export function calendarQuota(doc: { count?: number } | undefined): { ok: boolean; next: number } {
  const count = typeof doc?.count === 'number' ? doc.count : 0;
  return count >= CALENDAR_DAILY_RUNS ? { ok: false, next: count } : { ok: true, next: count + 1 };
}

export const dayKey = (ms: number) => new Date(ms).toISOString().slice(0, 10);
