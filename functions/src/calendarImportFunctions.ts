/**
 * `importCalendarBookings` — Find my bookings (spec 2026-12-11). Order: the request, AI consent (calendar), Pro, the
 * daily limit (claimed before any cost, given back on an AI failure), one Gemini call turning the events into bookings,
 * then Smart import's planImport with source 'calendar' (fills blanks only) in the same per-person transaction as email,
 * then trip matching for new bookings. Events are never stored or logged — only counts.
 */
import * as admin from 'firebase-admin';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { GoogleGenerativeAI, type GenerationConfig } from '@google/generative-ai';
import { GEMINI_MODEL, thinkingFor } from './agentModel';
import { AI_CONSENT_REQUIRED_MESSAGE, hasAiConsent } from './aiConsent';
import { isPaidTier } from './flightPolling';
import { buildExtractionPrompt } from './parseTravelConfirmation';
import { bookingsFromParse } from './emailImport';
import { planImport, type Saved } from './bookingMerge';
import { calendarEventsText, calendarPrompt, calendarQuota, dayKey, MAX_CALENDAR_BOOKINGS, validCalendarRequest } from './calendarImport';
import { matchOne } from './bookingMatchFunctions';

const db = () => admin.firestore();

export const importCalendarBookings = onCall({ region: 'us-central1', timeoutSeconds: 120, memory: '512MiB' }, async (req) => {
  if (!req.auth) throw new HttpsError('unauthenticated', 'Must be signed in');
  const uid = req.auth.uid;
  const ask = validCalendarRequest(req.data);
  if (!ask) throw new HttpsError('invalid-argument', "Couldn't read your calendar. Try again");

  const user = (await db().doc(`users/${uid}`).get()).data();
  if (!hasAiConsent(user, 'calendar')) throw new HttpsError('failed-precondition', AI_CONSENT_REQUIRED_MESSAGE);
  if (!isPaidTier(String(user?.tier ?? 'free'))) throw new HttpsError('permission-denied', 'Find my bookings is a Pro feature.');

  const now = Date.now();
  const quotaRef = db().doc(`usage_quotas/${uid}/calendarImports/${dayKey(now)}`);
  await db().runTransaction(async (tx) => {
    const q = calendarQuota((await tx.get(quotaRef)).data() as { count?: number } | undefined);
    if (!q.ok) throw new HttpsError('resource-exhausted', "You've checked your calendar a few times today. Try again tomorrow.");
    tx.set(quotaRef, { count: q.next }, { merge: true });
  });
  const giveBack = () => db().runTransaction(async (tx) => {
    const c = ((await tx.get(quotaRef)).data()?.count ?? 1) as number;
    tx.set(quotaRef, { count: Math.max(0, c - 1) }, { merge: true });
  }).catch(() => {});

  let parsed: unknown = null;
  try {
    const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY ?? '').getGenerativeModel({
      model: GEMINI_MODEL,
      generationConfig: { responseMimeType: 'application/json', thinkingConfig: thinkingFor(GEMINI_MODEL) } as GenerationConfig,
    });
    const out = (await model.generateContent([{ text: calendarPrompt(buildExtractionPrompt()) }, { text: calendarEventsText(ask.events) }], { timeout: 90_000 })).response.text();
    parsed = JSON.parse(out.replace(/^```json\s*/m, '').replace(/\s*```$/m, '').trim());
  } catch (err) {
    console.warn('importCalendarBookings: AI failed', { uid, err: String(err).slice(0, 160) });
    await giveBack();
    throw new HttpsError('unavailable', "Couldn't read your calendar right now. Try again");
  }

  const docs = bookingsFromParse(parsed, { uid, emailImportId: `cal_${ask.runId}`, nowIso: new Date(now).toISOString() }, MAX_CALENDAR_BOOKINGS)
    .map((d) => ({ ...d, emailKind: 'confirmation' as const, data: { ...d.data, source: 'calendar' } }));
  if (docs.length === 0) return { added: 0, updated: 0, unchanged: 0 };

  const lockRef = db().doc(`users/${uid}/private/importLock`);
  let created: { ref: FirebaseFirestore.DocumentReference; kind: 'boarding_pass' | 'reservation' }[] = [];
  let updated = 0; let unchanged = 0;
  try {
    await db().runTransaction(async (tx) => {
      created = []; updated = 0; unchanged = 0;
      await tx.get(lockRef);
      const wallet: Saved[] = [];
      for (const col of ['boarding_passes', 'reservations'] as const) {
        if (!docs.some((d) => d.collection === col)) continue;
        (await tx.get(db().collection(col).where('ownerUid', '==', uid))).docs.forEach((s) => wallet.push({ id: s.id, collection: col, data: s.data() }));
      }
      const plan = planImport(docs, wallet, { sentAtMs: now, nowMs: now, source: 'calendar' });
      for (const u of plan.updates) {
        // Calendar matches only fill blanks; the stamp is left alone so a later email still counts as newer.
        const { lastImportSentAtMs: _stamp, ...fill } = u.result.update;
        if (u.result.filled.length) { tx.update(db().doc(`${u.collection}/${u.id}`), fill); updated++; } else unchanged++;
      }
      for (const c of plan.creates) {
        const { lastImportSentAtMs: _stamp, ...data } = c.data;
        const ref = db().collection(c.collection).doc();
        tx.set(ref, data);
        created.push({ ref, kind: c.collection === 'boarding_passes' ? 'boarding_pass' : 'reservation' });
      }
      if (created.length || updated) tx.set(lockRef, { atMs: now }, { merge: true });
    });
  } catch (err) {
    // Nothing was saved: give the run back so the retry isn't charged twice (final review M4).
    console.warn('importCalendarBookings: save failed', { uid, err: String(err).slice(0, 160) });
    await giveBack();
    throw new HttpsError('unavailable', "Couldn't save your bookings right now. Try again");
  }
  for (const c of created) await matchOne(uid, c.kind, c.ref.id).catch(() => undefined);
  console.log('importCalendarBookings', { uid, events: ask.events.length, added: created.length, updated, unchanged });
  return { added: created.length, updated, unchanged };
});
