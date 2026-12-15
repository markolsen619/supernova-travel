import * as Calendar from 'expo-calendar';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/services/firebase';
import { useAiConsentStore } from '@/stores/useAiConsentStore';
import { autoCheckAllowed, pickTravelEvents, type CalCalendar, type CalEvent, type SentEvent } from '@/utils/calendarBookings';

/**
 * Find my bookings on the phone (spec 2026-12-11): read upcoming events (read only), keep the travel ones
 * (utils/calendarBookings), send only those to importCalendarBookings, and remember what was sent.
 */
const SENT_KEY = (uid: string) => `calendarSent:${uid}`;
export const AUTO_KEY = (uid: string) => `calendarAuto:${uid}`;
const LAST_AUTO_KEY = (uid: string) => `calendarAutoLast:${uid}`;
const YEAR_MS = 366 * 86_400_000;

export async function calendarPermission(): Promise<'granted' | 'denied' | 'undetermined'> {
  const p = await Calendar.getCalendarPermissionsAsync();
  return p.granted ? 'granted' : p.canAskAgain ? 'undetermined' : 'denied';
}

export async function askCalendarPermission(): Promise<boolean> {
  return (await Calendar.requestCalendarPermissionsAsync()).granted;
}

async function sentSet(uid: string): Promise<Set<string>> {
  try { return new Set(JSON.parse((await AsyncStorage.getItem(SENT_KEY(uid))) ?? '[]')); } catch { return new Set(); }
}

export async function rememberSent(uid: string, keys: string[]): Promise<void> {
  const s = await sentSet(uid);
  keys.forEach((k) => s.add(k));
  // Bounded: the newest 2000 keys are plenty for a year of travel.
  await AsyncStorage.setItem(SENT_KEY(uid), JSON.stringify([...s].slice(-2000))).catch(() => {});
}

export async function scanCalendar(uid: string): Promise<{ send: SentEvent[]; keys: string[]; travelCount: number }> {
  const calendars = (await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT)) as unknown as CalCalendar[];
  const now = Date.now();
  const raw = await Calendar.getEventsAsync(calendars.map((c) => c.id), new Date(now - 86_400_000), new Date(now + YEAR_MS));
  const events: CalEvent[] = raw.map((e) => ({
    id: e.id, calendarId: e.calendarId, title: e.title ?? '', startDate: String(e.startDate), endDate: String(e.endDate),
    allDay: !!e.allDay, location: e.location ?? null, notes: e.notes ?? null, lastModifiedDate: e.lastModifiedDate ? String(e.lastModifiedDate) : null,
    url: e.url ?? null, recurring: !!e.recurrenceRule,
  }));
  return pickTravelEvents(events, calendars, now, await sentSet(uid));
}

export async function runFind(uid: string): Promise<{ added: number; updated: number; unchanged: number; travelCount: number }> {
  const { send, keys, travelCount } = await scanCalendar(uid);
  if (send.length === 0) return { added: 0, updated: 0, unchanged: 0, travelCount };
  const runId = `r${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`;
  const res = await httpsCallable<unknown, { added: number; updated: number; unchanged: number }>(functions, 'importCalendarBookings', { timeout: 120_000 })({ runId, events: send });
  await rememberSent(uid, keys);
  return { ...res.data, travelCount };
}

/** The daily re-check on app open: on, permitted, and not run in the last 20 hours. */
export async function autoCheckDue(uid: string): Promise<boolean> {
  const on = (await AsyncStorage.getItem(AUTO_KEY(uid)).catch(() => null)) === '1';
  if (!on) return false;
  const permitted = (await calendarPermission().catch(() => 'denied')) === 'granted';
  const lastMs = Number((await AsyncStorage.getItem(LAST_AUTO_KEY(uid)).catch(() => null)) ?? 0);
  return autoCheckAllowed({ on, permitted, consentVersion: useAiConsentStore.getState().version, lastMs, nowMs: Date.now() });
}

export async function markAutoRan(uid: string): Promise<void> {
  await AsyncStorage.setItem(LAST_AUTO_KEY(uid), String(Date.now())).catch(() => {});
}
