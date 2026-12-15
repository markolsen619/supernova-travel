/**
 * Find my bookings (spec docs/superpowers/specs/2026-12-11-getting-bookings-in-design.md): which calendar events are
 * travel, and exactly what of them leaves the phone. Gmail ("Events from Gmail") and Apple Mail already add flights,
 * trains, stays and reservations to the calendar. Supernova's own subscribed calendar is never read back. Pure.
 */
import { hasAiConsent } from '@/utils/aiConsent';

export interface CalEvent { id: string; calendarId: string; title: string; startDate: string; endDate: string; allDay: boolean; location?: string | null; notes?: string | null; lastModifiedDate?: string | null; url?: string | null; recurring?: boolean }
export interface CalCalendar { id: string; title: string; source?: { name?: string } | null }
export interface SentEvent { id: string; title: string; start: string; end: string; allDay: boolean; location: string | null; notes: string | null }

/** What the server keeps from one run (MAX_CALENDAR_BOOKINGS): more would be read and dropped, then never sent again. */
export const MAX_EVENTS = 30;
const NOTES_MAX = 500;
const YEAR_MS = 366 * 86_400_000;
// Our feed's events carry URL:https://supernovatravel.xyz (calendarFeed.ts); a subscribed calendar named after its link holds our domain.
const OURS = /supernovatravel|supernova-a2125/i;
// Travel words only — never bare "check-in", "ride", "bus", "booking", "station" or an arrow, which meetings use (final review I4).
const TITLE = /\b(flight|flug|vuelo|train|zug|ferry|hotel|reservation|car rental|rental car|airbnb|cruise)\b|\bstay at\b|\b(bus|coach) to\b|\bcheck[- ]?in\s*:/i;
const ROUTE = /\b[A-Z]{3}\s*(→|->|–|-)\s*[A-Z]{3}\b/;
const PLACE = /\b(airport|aeropuerto|aéroport|flughafen|bahnhof|hauptbahnhof|gare|stazione|estación|hbf|train station|railway station|bus station)\b|\([A-Z]{3}\)/i;

export function isOurCalendar(c: CalCalendar): boolean {
  return /supernova/i.test(c.title) || OURS.test(c.source?.name ?? '');
}

export function looksLikeTravel(e: CalEvent): boolean {
  return TITLE.test(e.title) || ROUTE.test(e.title) || PLACE.test(e.location ?? '');
}

export const sentKey = (e: CalEvent) => `${e.id}|${e.lastModifiedDate ?? e.startDate}`;

export function pickTravelEvents(events: CalEvent[], calendars: CalCalendar[], nowMs: number, alreadySent: Set<string>): { send: SentEvent[]; keys: string[]; travelCount: number } {
  const ours = new Set(calendars.filter(isOurCalendar).map((c) => c.id));
  const travel = events.filter((e) => {
    if (ours.has(e.calendarId)) return false;
    if (OURS.test(e.title) || OURS.test(e.notes ?? '') || OURS.test(e.location ?? '') || OURS.test(e.url ?? '')) return false;
    // A booking is a one-off; a repeating event is a meeting or a habit (and on iOS every occurrence shares one id).
    if (e.recurring || !e.title.trim()) return false;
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
      location: e.location ? e.location.slice(0, 300) : null, notes: e.notes ? e.notes.slice(0, NOTES_MAX) : null,
    })),
  };
}

export function findSummary(r: { added: number; updated: number; unchanged: number; travelCount?: number }): string {
  const had = r.updated + r.unchanged;
  if (r.added === 0) {
    if (had) return 'Your wallet already has everything in your calendar';
    return r.travelCount ? 'Nothing new in your calendar since your last check' : 'No travel bookings found in your calendar yet';
  }
  const added = `Added ${r.added} booking${r.added === 1 ? '' : 's'}`;
  return had ? `${added} · ${had} ${had === 1 ? 'was' : 'were'} already in your wallet` : added;
}

/** The daily re-check (final review I6): switched on, calendar permitted, AI consent still given, and not run in 20 hours. */
export function autoCheckAllowed(o: { on: boolean; permitted: boolean; consentVersion: number | null | undefined; lastMs: number; nowMs: number }): boolean {
  return o.on && o.permitted && hasAiConsent(o.consentVersion, 'calendar') && o.nowMs - o.lastMs > 20 * 3_600_000;
}

/** A manual run turns the daily check on only if the person has never chosen (final review I7): stored null = never set. */
export const shouldTurnOnAuto = (stored: string | null) => stored === null;
