/**
 * Find my bookings (spec docs/superpowers/specs/2026-12-11-getting-bookings-in-design.md): which calendar events are
 * travel, and exactly what of them leaves the phone. Gmail ("Events from Gmail") and Apple Mail already add flights,
 * trains, stays and reservations to the calendar. Supernova's own subscribed calendar is never read back. Pure.
 */
export interface CalEvent { id: string; calendarId: string; title: string; startDate: string; endDate: string; allDay: boolean; location?: string | null; notes?: string | null; lastModifiedDate?: string | null }
export interface CalCalendar { id: string; title: string; source?: { name?: string } | null }
export interface SentEvent { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null; notes: string | null }

export const MAX_EVENTS = 60;
const YEAR_MS = 366 * 86_400_000;
const OURS = /supernovatravel|supernova-a2125/i;
const TITLE = /\b(flight|flug|vol|vuelo|train|zug|rail|bus|ferry|stay|hotel|check[- ]?in|reservation|booking|ride|car rental|rental car|airbnb|cruise)\b|→|->/i;
const FLIGHT_NO = /\b[A-Z]{2}\s?\d{2,4}\b/;
const PLACE = /\b(airport|aeropuerto|aéroport|flughafen|terminal|station|bahnhof|hauptbahnhof|gare|stazione|estación|hbf)\b|\([A-Z]{3}\)/i;

export function isOurCalendar(c: CalCalendar): boolean {
  return /^supernova\b/i.test(c.title.trim()) || OURS.test(c.source?.name ?? '');
}

export function looksLikeTravel(e: CalEvent): boolean {
  return TITLE.test(e.title) || FLIGHT_NO.test(e.title) || PLACE.test(e.location ?? '');
}

export const sentKey = (e: CalEvent) => `${e.id}|${e.lastModifiedDate ?? e.startDate}`;

export function pickTravelEvents(events: CalEvent[], calendars: CalCalendar[], nowMs: number, alreadySent: Set<string>): { send: SentEvent[]; keys: string[]; travelCount: number } {
  const ours = new Set(calendars.filter(isOurCalendar).map((c) => c.id));
  const travel = events.filter((e) => {
    if (ours.has(e.calendarId)) return false;
    if (OURS.test(e.title) || OURS.test(e.notes ?? '') || OURS.test(e.location ?? '')) return false;
    const start = Date.parse(e.startDate); const end = Date.parse(e.endDate);
    if (!Number.isFinite(start) || (Number.isFinite(end) ? end : start) < nowMs || start > nowMs + YEAR_MS) return false;
    return looksLikeTravel(e);
  }).sort((a, b) => Date.parse(a.startDate) - Date.parse(b.startDate));
  const fresh = travel.filter((e) => !alreadySent.has(sentKey(e))).slice(0, MAX_EVENTS);
  return {
    travelCount: travel.length,
    keys: fresh.map(sentKey),
    send: fresh.map((e) => ({
      id: e.id, title: e.title.slice(0, 300), start: e.startDate, end: e.endDate, allDay: !!e.allDay,
      location: e.location ? e.location.slice(0, 300) : null, notes: e.notes ? e.notes.slice(0, 2000) : null,
    })),
  };
}

export function findSummary(r: { added: number; updated: number; unchanged: number }): string {
  const had = r.updated + r.unchanged;
  if (r.added === 0) return had ? 'Your wallet already has everything in your calendar' : 'No travel bookings found in your calendar yet';
  const added = `Added ${r.added} booking${r.added === 1 ? '' : 's'}`;
  return had ? `${added} · ${had} ${had === 1 ? 'was' : 'were'} already in your wallet` : added;
}
