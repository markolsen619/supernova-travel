# Getting bookings in: smart import + find my bookings

**Status:** design approved in conversation (2026-12-11); spec for review.

## Why

The owner's verdict after the European Christmas Markets trip:
- The wallet and its trip link were the most useful features.
- "It worked for us, but could be much better for the average user."

Two problems stood out:
1. **Duplicates.** A reminder or check-in email forwarded to the same import address created a second booking, which had to be deleted by hand.
   - Flights already update the saved pass (`existingPassFor`), but **overwrite silently**.
   - Hotels, trains and other reservations are never matched at all.
2. **Getting connected is too hard** for non-technical people. Today it takes a personal forwarding address, a Gmail filter and Gmail's confirmation link.

The data from that trip:
- 18 bookings, all imported by email, all linked to the trip automatically.
- 4 had no time.
- 2 booking stops were deleted from the itinerary by hand.

**The owner's rule: "It needs to have trust built into it because users will be trusting the app."**

**Test that proved the calendar route:** with Supernova's own calendar hidden, the owner's iPhone calendar still showed what **Gmail** had added by itself (Events from Gmail):
- both flights;
- 4 trains ("Train to …");
- "Stay at Habyt Vienna";
- a "Ride reservation".

It missed 6 of 7 stays.

## Scope

1. **Smart import.** Every way in (email today; the calendar below) matches against the wallet first, then fills, updates or asks, by the trust rules. Duplicates already in a wallet are found and offered for merging.
2. **Find my bookings.** A one-tap import of the travel events Gmail and Apple Mail put in the phone's calendar.

**Later projects, not this one:**
- share from the email app (PDF/text in the share extension);
- the shared `plans@supernovatravel.xyz` address;
- "Connect Outlook";
- "Connect Gmail" (Google's restricted-scope assessment).

## The trust rules (binding)

1. **Merge only when sure.**
   - **Sure:** same kind (boarding pass / hotel / train / restaurant / activity / car) **and** the same confirmation code, compared case-insensitively with spaces and dashes removed. For flights: the same flight number departing within 18 h (today's `existingPassFor`).
   - **Probably the same:** same kind, same day, and the same place or name, with no code to compare on at least one side. **Never merged automatically.** It's saved and marked as possibly the same, and the person chooses **Merge** or **Keep both**.
2. **Filling a blank is automatic and announced.** A field the booking didn't have is added: time, address, platform, seat, gate, code. One notice lists what was added.
3. **Changing a value is applied, visible and undoable.**
   - **What can change:** a value that differs, such as a time, date, seat, gate or check-out.
   - **How it's recorded:** the change is applied and written to the booking's history as field, old → new, the email's sent time, and the source.
   - **How it's announced:** "Your train to Vienna changed: 09:19 → 09:49 · Undo".
   - **Old emails never win:** an email sent before the last one applied to that booking changes nothing.
4. **The person's own edits win.** A field the person edited by hand is never overwritten. The email's value is kept as a suggestion: "The email says 09:49 · Use it".
5. **Nothing is ever deleted by an import.** A cancellation marks the booking **cancelled**, showing "Cancelled, per your email on Dec 2", with **Remove** and **Keep**.
6. **The calendar is a weaker source than email.**
   - A calendar match **only fills blanks**; it never changes a value or cancels.
   - A calendar booking that matches an email booking merges into it.
   - A later email can update a calendar-made booking under rules 2–5.

## Smart import: server

**The email reader (Gemini prompt + schema)** gains, for each booking:
- `emailKind`: `confirmation | reminder | change | cancellation`.

The import also passes the **email's sent time** (`mail.date`; else the time it arrived) to the writer.

**Matching:** pure `functions/src/bookingMerge.ts`.
- **Inputs:** `matchBooking(incoming, wallet)` → `{ kind: 'sure', id } | { kind: 'probably', id } | { kind: 'new' }`, by rule 1.
  - Each wallet booking is matched at most once per email, so two passengers' passes never land on one.
  - Bookings marked cancelled can still match, so a re-confirmation can clear "cancelled" through a change.
- **Output:** `mergeWrite(existing, incoming, { source, sentAtMs, nowMs })` → `{ update, history: Change[], suggestions, notice }`.
  - It applies rules 2–6 field by field over a whitelist per kind.
  - **Never touched:** owner, trip link, wallet / Apple / Google Wallet state, `sharedWithTrip`, `showInCalendar`.
  - It replaces `emailPassUpdate`.
- **New fields on boarding passes and reservations** (all optional, so older apps ignore them):
  - `importHistory`: `{ atMs, sentAtMs, source: 'email' | 'calendar', changes: { field, from, to }[], undone?: boolean }[]`, newest 20.
  - `lastImportSentAtMs`: number.
  - `importSuggestions`: `{ [field]: value }`, from rule 4.
  - `possibleDuplicateOf`: string, a booking id, from rule 1 "probably". Cleared by Merge or Keep both.
  - `cancelledByImport`: `{ sentAtMs }`, from rule 5.
  - `userEdited`: string[], field names, written by the app when the person edits a field (see App).

**Writes:**
- Still **one batch per email**: everything is saved or nothing is.
- Booking stops and shared copies follow through the existing triggers. A changed date moves the stop (bookingStops already follows a booking's date).

**Notifications:** one push per email, `email_import_update` with `kind` + `id`:
- **"Added the 09:19 departure to your train to Vienna"** (filled blanks);
- **"Your train to Vienna changed: 09:19 → 09:49"** (changes);
- **"Your Hotel Sacher booking was cancelled"** (cancellation);
- **"Saved your train to Vienna · it may already be in your wallet"** (probably-the-same).

New bookings keep today's pushes. The type is mapped in `utils/notificationRoute.ts` and `functions/src/pushData.ts` (the booking's detail screen).

**Merge callable `mergeBookings({ kind, keepId, dropId })`:**
- **Who:** the owner of both bookings, of the same kind.
- **Kept:** the booking with more filled fields keeps its id. The other's non-empty fields fill its blanks (no overwrites), and the histories are combined.
- **The dropped booking** is deleted: its share, stop and calendar entry go through the existing delete triggers.
- **Trip link:** the dropped booking's link is kept if the kept booking had none.

## Smart import: app

- **Booking detail screens** (pass and reservation):
  - **"Updated from your email on Nov 20"** under the title, when `importHistory` has entries. Tapping it opens the history (old → new, date, source).
  - Each change not yet undone has **Undo**: the app writes back `from` for each field and marks the entry `undone`. It's a normal owner write, already allowed by the rules.
- **Banners** on the detail screen and as a small badge on the wallet row:
  - **Suggestions:** "The email says 09:49 · Use it" (applies it and clears the suggestion), with ✕ to dismiss.
  - **Cancelled:** "Cancelled, per your email on Dec 2 · Remove / Keep".
  - **Possibly the same:** "Looks like the same booking as … · Merge / Keep both".
- **Duplicates already in a wallet:**
  - Pure `utils/bookingDuplicates.ts` finds them on the phone from the loaded wallet, using rule 1 again: sure plus probably-the-same pairs, with no server reads.
  - One wallet banner, **"2 bookings look like duplicates · Review"**, lists each pair with **Merge / Keep both**.
  - **Keep both** is remembered per pair on the phone (`dupDismissed:{uid}`).
- **Hand edits:** the reservation and pass edit forms add each changed field's name to `userEdited`.

## Find my bookings (calendar)

**Where:**
- the wallet's empty state, and its add menu: **"Find my bookings"**;
- a one-time card on Home for Pro users with an upcoming trip and few bookings.

**Flow:**
1. A short explainer: "Gmail and Apple Mail add flights, trains and hotels to your calendar. Supernova can read those, only upcoming travel, to fill your wallet." Then **Allow calendar access**, which brings up the system prompt (`expo-calendar`; read only).
2. **The phone picks the events.** Pure `utils/calendarBookings.ts`:
   - **Window:** now to 12 months ahead.
   - **Excluded:** Supernova's own subscribed calendar (title "Supernova trips", or a source on our domains), all-day "Day N" entries, and our UID pattern.
   - **Kept:** events that look like travel: titles like "Flight to …", "Train to …", "Stay at …", "Reservation at …", "Ride …", "Car rental …", "Check-in …", or a location naming an airport or station.
   - **Cap:** at most 60 events.
3. **What's sent:** only those events' title, start/end, location and notes go to a new callable `importCalendarBookings`.
   - **Consent:** AI consent purpose `calendar`, version 5 (`AI_CONSENT_VERSION` → 5; the other purposes keep their minimums).
   - **Reading:** one Gemini call turns them into bookings using the same booking shape as the email import. The response schema adds the event's id per booking.
   - **Writing:** the server runs Smart import with `source: 'calendar'`, so rule 6 applies.
4. **The result:** "Found 9 bookings · 7 added, 2 already in your wallet". The new bookings link to trips through the existing `matchBooking`.

**Repeat runs:**
- **When:** after the first run, the app checks again when it opens, at most once a day, only with permission granted and the switch on.
- **What's sent:** only events not sent before, with event id + last-modified kept on the phone (`calendarSent:{uid}`).
- **Setting:** Settings → Wallet → **Find bookings in my calendar**, on/off.

**Plan and limits:**
- Pro, like email import. A free account runs the scan and sees "Found 9 bookings · Unlock with Pro", opening the paywall.
- At most 3 runs a day and 60 events a run, in `usage_quotas`. The cost is one Gemini call per run, about $0.002.

**Privacy:**
- Only travel-looking upcoming events leave the phone, and only to our server and Gemini under consent.
- Nothing about other events is sent.
- The calendar is read, never written.

**Disclosures:**
- **Privacy policy:** a paragraph.
- **Apple App Privacy:** a new data type for the travel events sent: most likely "Other User Content", used for App Functionality and not linked to tracking. The exact category is confirmed when submitting.
- **Play Data safety:** calendar.
- **App Review notes.**
- **iOS:** `NSCalendarsFullAccessUsageDescription` (iOS 17+: "Supernova reads upcoming travel in your calendar — flights, trains and hotels — to fill your wallet.").
- **Android:** `READ_CALENDAR`.

## Build order and release

1. **Smart import, server:** `bookingMerge.ts`, the email prompt, `mergeBookings`, push copy. Deployable alone; older apps see fewer duplicates straight away.
2. **Smart import, app:** history, Undo, banners, duplicate review, `userEdited`. JavaScript only.
3. **Find my bookings:** the `expo-calendar` native module, so a store build and a version bump. Plus the callable, consent v5 and the disclosures.

## Testing

**Pure tests:**
- `matchBooking`:
  - code normalisation;
  - kinds kept apart;
  - flight rule;
  - "probably" only without a code;
  - one match per email.
- `mergeWrite`:
  - fill vs change;
  - an older email is ignored;
  - user-edited fields become suggestions;
  - cancellation;
  - the calendar only fills;
  - whitelist only;
  - history capped at 20.
- **Duplicate pairs:** finding them; Keep both remembered.
- **`calendarBookings` filters:** Supernova's calendar excluded; travel titles; window; cap.
- **Push copy.**
- **Merge combination:** blanks filled, histories combined, trip link kept.

**On a real account:**
- run the matcher read-only over the owner's wallet; it should find no false pairs among the 18 trip bookings;
- forward one reminder email for an existing booking; it should update, not duplicate;
- on device, run Find my bookings against the owner's calendar.
