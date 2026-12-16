# App Store / Play text for 1.2.2

> Drafted 2026-12-16 for iOS build 82 (Android: version code 29). Description unchanged from 1.2.0 (`docs/app-store-1.2.0.md`); review notes: replace NEW IN 1.2.1 with the section below.
> **App Privacy / Data safety: changes (owner to confirm in each console).** Find my bookings (Pro, optional, after AI consent) sends upcoming travel-looking calendar events (title, times, location, notes ≤ 500 characters) to our server and Google Gemini to create wallet bookings. Events themselves aren't stored; only the resulting bookings. Not used for tracking or ads. New permission: calendar (iOS full access, read only in practice; Android READ_CALENDAR + WRITE_CALENDAR, the app never writes).

## What's New (App Store, also Play "What's new" — Play limit 500 characters)

```
Find my bookings: Gmail and Apple Mail already add your flights, trains and hotels to your calendar. One tap turns them into wallet bookings, and nothing is added twice. Forwarded reminder and change emails now update the booking you already have instead of adding a copy. See what changed and undo it, your own edits are never overwritten, and possible duplicates in your wallet can be merged.
```

## App Review notes — replace NEW IN 1.2.1 with

```
NEW IN 1.2.2
Find my bookings (Wallet → "Find my bookings in your calendar"; Pro): after the user allows calendar access and AI data sharing, the app reads upcoming calendar events on the device, keeps only ones that look like travel (flights, trains, hotels, reservations), and sends those events' title, times, location and notes to our server, which uses Google Gemini to turn them into wallet bookings. The calendar is never changed; reminders are never read (iOS requires the reminders purpose string because the calendar framework includes reminders). The demo account is free, so the screen shows the count of travel events found and the Pro paywall. Smart import: forwarded booking emails update an existing booking instead of duplicating it, with a change history and Undo.
```

## Permission strings
- NSCalendarsFullAccessUsageDescription: "Supernova reads upcoming travel in your calendar — flights, trains and hotels — to fill your wallet."
- NSRemindersFullAccessUsageDescription: "Supernova never reads or changes your reminders. iOS asks for this text because the calendar tools it uses include reminders."
