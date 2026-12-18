# Crash reporting and funnel counts

**Status:** design approved in conversation (2026-12-17); spec for review.

## Why

**Crashes go unseen.**
- On 2026-12-15, TestFlight build 81 crashed at launch on every iPhone. The cause was a native fatal error in `expo-calendar`.
- We found it only because the owner reported it. We had no crash report, no stack trace, and no way to read App Store Connect's crash logs from here.
- With marketing coming, a crash that hits strangers must show up within minutes, with its cause.

**Nobody knows where new users drop off.** Before spending on ads, we need to see where new users stop: sign-up → first trip → invite → paywall → trial → paid.

**Owner's choices (2026-12-17):**
- Sentry for crashes, our own Firestore records for the funnel.
- An email on a new kind of crash or a spike.
- Funnel numbers read on request (I run a report); no dashboard and no weekly email.

## Goals and non-goals

**Goals:**
- Native and JavaScript crashes on iOS and Android, with readable stack traces per build.
- A crash-free-session rate per release.
- Email alerts for new issues and spikes.
- Cohort funnel counts from first-party data.

**Non-goals:**
- No advertising or attribution SDKs, no App Tracking Transparency, no session replay, no performance tracing (sample rate 0).
- No per-screen analytics or event streams.
- No dashboard.

## Part 1: Crash reporting (Sentry)

### SDK and build

- **Packages:**
  - `@sentry/react-native` (the version `npx expo install` picks for SDK 54);
  - its Expo config plugin (`@sentry/react-native/expo`) in `app.json`, with `organization` and `project`;
  - Metro wrapped with `getSentryExpoConfig` in `metro.config.js`, so bundles carry debug ids.
- **Source maps and native debug symbols** upload during EAS builds:
  - The auth token comes from the EAS secret `SENTRY_AUTH_TOKEN`; it never goes in the repo or `.env.local`.
  - A build without the token still succeeds; it just has unreadable traces. Set `SENTRY_DISABLE_AUTO_UPLOAD` only for local prebuilds.
- **The DSN** (a public key) comes from `EXPO_PUBLIC_SENTRY_DSN`, set in EAS for `preview` and `production` and added to `.env.local.example`. With no DSN, Sentry is never initialised.
- **Native change:** a store build and a version bump (1.2.3).

### Initialisation (`services/crashReporting.ts`)

Called once at the top of `app/_layout.tsx`, before anything else runs. The options are built by pure `utils/crashReporting.ts` `sentryOptions(env)`:
- `enabled` only when a DSN is present and the build profile is `preview` or `production` (from `Constants.expoConfig` / `Updates.channel`); development builds never report.
- `environment` = the channel; `release` = `com.supernovatravel.app@{version}+{build}`; `dist` = build number.
- `sendDefaultPii: false`, `tracesSampleRate: 0`, `profilesSampleRate: 0`, no replay integration.
- `enableAutoSessionTracking: true` (crash-free sessions).
- `attachScreenshot: false`, `attachViewHierarchy: false`.
- `beforeSend` / `beforeBreadcrumb` run the scrubber below.

The root layout is wrapped with `Sentry.wrap` so errors that kill the React tree are captured. Expo Router's navigation container is registered, so breadcrumbs show route names.

### The person behind a crash

- `setUser({ id })` on sign-in, where `id` = the first 16 hex characters of SHA-256(`supernova:` + uid). It's computed on the phone; the raw uid is never sent.
- `setUser(null)` on sign-out and account deletion.
- `scripts/crash-user.mjs <username|uid>` prints the hash so a report can be matched to an account when the owner asks.
- Never sent: email, name, username or IP address (`sendDefaultPii: false`, plus the scrubber).

### Scrubber (pure `utils/crashScrub.ts`, unit-tested)

Applied to the event message, exception values, breadcrumb messages and data, request URLs, and the tags and extra fields:
- email addresses → `[email]`;
- query strings removed from every URL;
- path tokens masked:
  - `/join/{token}`, `/cal/{token}` and `/wallet/apple/{token}` → `…/[token]`;
  - `{token}@supernovatravel.xyz` → `[import-address]`;
- route breadcrumbs keep the route pattern (`/trip/[id]`) but drop parameter values;
- `console` breadcrumbs dropped, since logs can hold data;
- breadcrumbs with `category` `ui.input` dropped;
- strings capped at 500 characters.

### Alerts (configured in Sentry by the owner, or by me with the owner's login steps)

- A new issue → email the owner.
- An issue with more than 10 events in 1 hour → email.
- Weekly digest off.

### Owner's one-time setup

1. Create a free Sentry account and an organization. Create a project with platform React Native, named `supernova`.
2. Send me the DSN. Create an auth token with `project:releases` and `org:read` scopes and run `eas secret:create --name SENTRY_AUTH_TOKEN …` yourself, or paste it and I run it, without printing it.

## Part 2: Funnel counts (first-party)

### Data

`funnel/{uid}`:
- **Access:** top-level and server-only; rules deny all client access.
- **Deletion:** `deleteAccount` removes it.
- **Fields** (each set once, never overwritten):

| Field | Meaning | Written by |
|---|---|---|
| `signedUpAt`, `platform` (`ios`/`android`/`unknown`), `method` (`password`/`google`/`apple`) | profile created | `onUserCreatedFunnel` (onDocumentCreated `users/{uid}`); platform and method via `funnelStep('signed_up_meta')` from `complete-profile`, since the server can't know the platform |
| `tabsAt` | first time the main tabs open (onboarding done) | app → `funnelStep('tabs')` |
| `firstTripAt`, `firstTripKind` (`ai`/`manual`/`photos`/`copy`) | first own trip created (not editorial) | `onTripCreatedFunnel` (onDocumentCreated `trips/{id}`) |
| `invitedAt` | first invite sent (in-app or link created) | `inviteToTrip`, `createTripInviteLink` |
| `paywallAt`, `paywallFrom` | first paywall shown | app → `funnelStep('paywall', from)`: the `/paywall` screen mount and `services/revenuecatUI.ts` before presenting |
| `trialAt` | RevenueCat `INITIAL_PURCHASE` with `period_type: TRIAL` | `syncTier` |
| `paidAt` | first non-trial purchase (`INITIAL_PURCHASE` normal, or `NON_RENEWING_PURCHASE` lifetime) | `syncTier` |
| `convertedAt` | first `RENEWAL` after a trial | `syncTier` |

**Rules (pure `functions/src/funnel.ts`, unit-tested):**
- `funnelPatch(existing, step, nowMs, extra)` returns only the fields not already set, or null.
- `FUNNEL_STEPS` and `PAYWALL_FROM` are the only accepted values.
- `firstTripKind(trip)` decides the trip kind.
- `revenueCatMilestone(event)` maps a RevenueCat event to a step.

**Writes** use a transaction (read, `funnelPatch`, set with merge), skipped when the patch is null.

### Callable `funnelStep({ step, from?, platform?, method? })`

- **Who:** signed-in callers only; it validates against the whitelists and writes through `funnelPatch`.
- **Limits:** no quota; each step is written at most once per account.
- **Allowed steps:** `signed_up_meta`, `tabs`, `paywall`.
- **The app:** `services/funnel.ts` `recordFunnelStep()` is fire-and-forget. It never throws, never blocks a screen, and is remembered on the phone (`funnelSent:{uid}:{step}`) so it isn't called again.

### Report: `scripts/funnel-report.mjs [--weeks N] [--include-owner]`

- **Read:** Admin SDK, read-only. It reads `funnel/*`, plus `users/*.isEditorial`, to exclude the editorial account, the App Review demo account and, unless the flag is passed, the owner's account.
- **Output:** for each sign-up week (Monday, UTC) and platform:
  - sign-ups;
  - the count and percentage reaching each step;
  - the step-to-step conversion;
  - the median days from sign-up to first trip.

  Plus an "all time" row.
- **Aggregation** is pure, in `scripts/lib/funnelReport.mjs`, and tested.

### Backfill: `scripts/backfill-funnel.mjs [--dry-run]`

- **Fills `signedUpAt`** from `users.createdAt` for existing accounts.
- **Fills `firstTripAt` / `firstTripKind`** from their earliest own trip.
- **Leaves the other steps unknown.**
- **Safe to re-run:** it goes through `funnelPatch`.

## Privacy and disclosures

- **Privacy policy:** two additions.
  - **Crash reports:** "When the app crashes or hits an error, it sends a report to Sentry, our crash-reporting provider: the error, the app version, the phone model and OS version, the screen, and a coded account identifier (not your name or email). We use it only to fix bugs."
  - **Funnel:** "We record when your account first reaches a few main steps (signing up, making a first trip, inviting someone, seeing or starting a subscription) to understand where the app is hard to use. This stays in our own database, isn't shared or sold, and is deleted with your account."
- **App Privacy (owner confirms; I can fill it in like 1.2.2):**
  - **Crash Data**, for App Functionality, linked, no tracking.
  - **Other Diagnostic Data:** already declared.
  - **Performance Data:** not collected, since tracing is off.
  - **Product Interaction**, for Analytics, linked, no tracking.
- **Play Data safety:**
  - **App info and performance:** Crash logs and Diagnostics, collected, not shared.
  - **App activity:** App interactions, collected, not shared, for Analytics.

## Testing

**Pure tests:**
- `crashScrub`: each pattern, URLs, breadcrumbs dropped or kept, the cap.
- `sentryOptions`: disabled without a DSN or in dev; release and dist strings; PII off; tracing 0.
- The user hash: stable, 16 hex characters, never the uid.
- `funnelPatch`: first write wins, whitelist.
- `firstTripKind`.
- `revenueCatMilestone` (trial, normal, lifetime, renewal after trial, refund ignored).
- Funnel report aggregation (weeks, platforms, exclusions, medians).

**Device check before submitting:** a hidden "Send test crash" action, only on preview builds (Settings → About, long-press the version). It sends one native crash and one JS error that show in Sentry with readable traces, and the email alert arrives.

**Funnel check:** a fresh test account through sign-up → trip → paywall shows those steps in `funnel-report`.

## Release

1. **Owner:** Sentry setup and the EAS secret.
2. **Server deploy:** `funnelStep`, `onUserCreatedFunnel`, `onTripCreatedFunnel`, `syncTier`, `inviteToTrip`, `createTripInviteLink`, `deleteAccount`, Firestore rules, and Hosting (privacy). Then run the backfill.
3. **Build:** a 1.2.3 store build; the test crash on a preview or TestFlight build; App Privacy and Data safety updated; submit.
