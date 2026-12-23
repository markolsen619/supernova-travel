# App Store / Play text for 1.2.3

> Drafted 2026-12-22 for iOS build 84 (Android: version code 31). Description unchanged; review notes: replace NEW IN 1.2.2 with the section below.
> **App Privacy / Data safety: changes.** Sentry crash reports (error, app version, device model/OS/language/time zone, screen, a coded account id; emails, private links and web addresses removed on the phone; a session note per launch) — App Privacy **Crash Data** + **Other Diagnostic Data** (already declared), App Functionality, linked, no tracking; Play **Crash logs** + **Diagnostics**. First-party funnel milestones in our own database — App Privacy **Product Interaction**, Analytics, linked, no tracking; Play **App interactions**, Analytics. Neither is shared or sold.

## What's New (App Store, also Play "What's new" — Play limit 500 characters)

```
Fixes a crash some Android phones hit when opening the app signed out. Email import now tells you when Gmail forwarding is done, and reminds you that emails already in your inbox need forwarding once. We now get crash reports, with no names or emails, so problems get fixed faster.
```

## App Review notes — replace NEW IN 1.2.2 with

```
NEW IN 1.2.3
Crash reporting through Sentry (error, app version, device model and OS, screen, a coded account id; no names or emails; emails and private links removed on the device). We also record when an account first reaches a few main steps (sign-up, first trip, invite, paywall, subscription) in our own database, to see where the app is hard to use; not shared. Email import explains Gmail forwarding more clearly. No new permissions.
```
