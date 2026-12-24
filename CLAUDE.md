# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
npx expo start          # start Metro bundler (press i/a/w for iOS/Android/Web)
npx expo start --ios    # launch iOS simulator directly
npx expo start --android
npm run lint            # expo lint (ESLint)
npm test                # jest --watchAll
cd functions && npm run build   # compile Cloud Functions TypeScript
cd functions && npm run deploy  # deploy Cloud Functions to Firebase
```

There is no separate build step for local dev — Expo handles transpilation at runtime. Cloud builds use EAS (`eas build --profile development|preview|production`).

**Over-the-air updates** (from 1.1.0; `expo-updates`): `runtimeVersion` policy **`appVersion`**, so an update reaches only builds with the same `version` — a JS update never lands on an older binary whose native code differs. Each build profile has its own **channel** (`development`, `preview`, `production`). JS/asset-only changes ship with `eas update --channel production --message "…"` (owner's OK, like a build); phones download on launch and apply on the next one. Anything native (a new module, a config plugin, `app.json` native keys, permissions) still needs a store build **and a version bump**, or the update would run against native code it doesn't match. **Updates are code-signed** (security review, 2026-11-02): phones accept only updates signed with the key at `~/.config/supernova/updates-keys/private-key.pem` (never in the repo; certificate `certs/certificate.pem`, valid to 2036, in `app.json` `updates.codeSigningCertificate`), so publish with `eas update --channel production --message "…" --private-key-path ~/.config/supernova/updates-keys/private-key.pem`. **Losing that key means no more updates to builds that carry this certificate** — keep a backup; replacing the certificate needs a new store build. **Signed updates need the EAS Production (or Enterprise) plan** — the account is on Starter (2026-12-10: `eas update` refused to publish), so until it's upgraded JS fixes ship as builds. A plain `eas update` also fails bundling web (`@rnmapbox/maps`); pass `--platform ios` / `--platform android`.

**EAS build profiles** (`eas.json`):
- `development` — dev client; iOS simulator + Android APK
- `preview` — internal distribution (device install)
- `production` — app store submission with auto-incremented versions

## Current state (keep this up to date — a new session starts here)

As of **2026-12-22**:
- **main** (`306fa7e`) = everything in 1.2.3, plus the first five minutes work (landed after the 1.2.3 build, so it ships with 1.2.4) and the referral spec and plan. **`feat/referrals`** (pushed) = the referral program, built, reviewed and fixed, `app.json` **1.2.4** — **not merged, not deployed, not built**. The owner deletes old branches themselves; `chore/impact-verification` stays unmerged on purpose.
- **Stores:** iPhone **1.2.2** live since 2026-12-16; **1.2.3 (build 84)** submitted 2026-12-22 with automatic release, still waiting for review when last checked. Android **1.2.3 (versionCode 31)** live in production. Managed publishing: after Google approves a release, click **Publish** in Play Console → Publishing overview. Store text: `docs/app-store-<version>.md`. Release history: 1.1.0 (2026-11-13), 1.2.0 (packing, holidays, widget), 1.2.1 (city-by-city playback), 1.2.2 (smart import), 1.2.3 (Sentry, funnel, Gmail confirm card, Android signed-out crash fix).
- **Next, on `feat/referrals`:** polish for new users — **approved by the owner 2026-12-22, no code written yet**: (1) first-trip card reads "Love it? Invite a friend · They get a month of Pro." and springs in (`InviteFriendsCard`); (2) light haptic on Settings → Invite friends; (3) official store badges on the `/r/` page, as on `linksPage`; (4) a capped sharer's notification says "They count toward your total. You've earned this year's free months."; (5) two claims at once: one wins, the other answers `already`, a retry re-checks blocks, and the app shares one in-flight claim per account; (6) clear a waiting referral code on a real sign-out only (the signed-out branch of the auth listener also runs on a signed-out cold start, where the code must survive); (7) retry a friend's undelivered month from their own `referrals/{uid}` record, even if the sharer deleted their account; (8) fix the comments that still call the free AI trip limit weekly. **Then**, each with its own short spec: airport transfers (affiliate), reserve a table (TheFork / OpenTable), golden hour + jet lag (on the phone).
- **Waiting for the owner's OK:** merge `feat/referrals`; deploy `getReferralCode`, `claimReferral`, `referralPage`, `onTripCreatedFunnel`, `deleteAccount`, the Firestore rules and Hosting, then check that `claimReferral` answers publicly (a first deploy can come up private and return 401); build and submit 1.2.4.
- **Pending later:** Live Activity updates with the app closed need an APNs auth key (**not set up yet**): Apple Developer → Keys → new key with Apple Push Notifications service, then put the `.p8` contents in `APNS_LA_KEY` (newlines as `\n`) and its Key ID in `APNS_LA_KEY_ID` in `functions/.env`, and redeploy `checkFlightStatus`. Add `{"/":"/join/*"}` and `{"/":"/r/*"}` to `hosting/.well-known/apple-app-site-association` and deploy Hosting once most iPhones run 1.2.4 (one file serves both domains; until then those links open the web page). Tighten the posts read rule (Private accounts, step 2). Billing alerts for Mapbox and AviationStack. Expo SDK upgrade in Jan–Feb 2027: Apple requires the iOS 27 SDK from April 2027.
- **Server deployed:** the functions on main are deployed, including `dayOfReminders`, `mergeBookings`, `importCalendarBookings`, `onTripWrittenLegModes` and the funnel (checked 2026-12-22). The referral functions are not: `/r/…` links answer 404 until they are. Google Wallet is **live** (`appConfig/wallet.googleWalletLive = true`).
- **Working rules with the owner:** production deploys, EAS builds, store submissions, merges and data repairs only on their explicit OK; deploy only the functions that changed; never print or commit secrets (`functions/.env`, `~/.config/supernova/*`, `google-service-account.json`, `.env.local`); the repo is **public** (secret-scan diffs before pushing; `docs/project-log.md` and `docs/claude-notes/` stay local). Never run `deleteAccount` on `editorial@galaxielabs.space`; the App Review demo account `appreview@galaxielabs.space` must stay free. Features go through spec (`docs/superpowers/specs/`) → plan (`docs/superpowers/plans/`) → build with tests → a fresh review → fixes.
- **Android uploads:** `eas build … --auto-submit` sometimes doesn't reach Play's internal track; check it and run `eas submit -p android --id <build id>` (a duplicate version code is refused harmlessly). Store listing/edit changes go through the Play Developer API with `google-service-account.json` (release to production + testing tracks).

## Environment

Copy `.env.local.example` to `.env.local` and fill in all keys. Client vars are prefixed `EXPO_PUBLIC_` so Expo exposes them to the bundle. Cloud Function vars are set via `firebase functions:config:set` or Firebase environment secrets — never `EXPO_PUBLIC_`.

| Variable | Where | Purpose |
|---|---|---|
| `EXPO_PUBLIC_FIREBASE_API_KEY` | client | Firebase API key |
| `EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN` | client | Firebase auth domain |
| `EXPO_PUBLIC_FIREBASE_PROJECT_ID` | client | Firebase project ID |
| `EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET` | client | Firebase storage bucket |
| `EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | client | Firebase messaging sender ID |
| `EXPO_PUBLIC_FIREBASE_APP_ID` | client | Firebase app ID |
| `EXPO_PUBLIC_GOOGLE_MAPS_API_KEY` | client | Google Places autocomplete (New API) |
| `EXPO_PUBLIC_REVENUECAT_IOS_KEY` | client | RevenueCat iOS SDK |
| `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` | client | RevenueCat Android SDK |
| `EXPO_PUBLIC_ALGOLIA_APP_ID` | client | Algolia search app ID |
| `EXPO_PUBLIC_BOOKING_AFFILIATE_ID` | client | Booking.com affiliate `aid`. **Optional** — without it the booking button still links out, it just earns nothing |
| `EXPO_PUBLIC_GYG_PARTNER_ID` | client | GetYourGuide affiliate `partner_id` (tours outside North America). **Optional** — links work without it, earning nothing |
| `EXPO_PUBLIC_AIRALO_LINK_TEMPLATE` / `EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE` / `EXPO_PUBLIC_12GO_LINK_TEMPLATE` / `EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE` | client | Affiliate link templates for eSIM, train and restaurant links (the first three via Travelpayouts; OpenTable's stays unset until we have a partner account) (`utils/partnerLinks.ts`): `{url}` = target URL-encoded (a network's redirect, e.g. Travelpayouts `https://tp.media/r?…&u={url}`), `{raw}` = target as is. **Optional** — unset links work, earning nothing. Read them only through `PARTNER_TEMPLATES`: a store build fills in only direct `process.env.EXPO_PUBLIC_X` reads, so passing the whole `process.env` gives empty values (this lost every tag until 1.2.4) |
| `EXPO_PUBLIC_VIATOR_PID` / `EXPO_PUBLIC_VIATOR_MCID` | client | Viator affiliate Partner ID and campaign (tours in the US, Canada, Mexico). **Optional**, as above |
| `EXPO_PUBLIC_ALGOLIA_SEARCH_KEY` | client | Algolia **Search-Only** key (never Admin) |
| `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` | client | Google Sign-In. Required **even on iOS** — it is the audience Firebase validates the ID token against. The iOS client ID is read from `GoogleService-Info.plist`, not from env |
| `ALGOLIA_APP_ID` | Cloud Function | Algolia sync (Admin key context) |
| `ALGOLIA_ADMIN_KEY` | Cloud Function | Algolia index write access |
| `AVIATIONSTACK_API_KEY` | Cloud Function | Flight status polling |
| `MAPBOX_TOKEN` | Cloud Function | Day-of drive time (the app's public `pk.` token) |
| `APNS_LA_KEY` / `APNS_LA_KEY_ID` | Cloud Function | **Optional.** APNs auth key (.p8) for server Live Activity updates; unset = no server updates |
| `GEMINI_API_KEY` | Cloud Function | AI trip generation (never expose to client) |
| `REVENUECAT_WEBHOOK_SECRET` | Cloud Function | `syncTier` webhook Authorization header |
| `REVENUECAT_SECRET_API_KEY` | Cloud Function | `reconcileTier` REST lookups: a v1 `sk_…` key, never on the client |
| `EXPO_PUBLIC_SENTRY_DSN` | client | Sentry crash reports (public DSN; preview/production builds only). **Optional** — unset, nothing is reported |
| `SENTRY_AUTH_TOKEN` | EAS secret | Source-map upload during EAS builds; never in the repo |

## Feature notes: read the one you need before touching that area

The detail lives in `docs/notes/`. **Never import these files here with `@`**: `CLAUDE.md` is reloaded constantly, and at 157 KB it kept filling the context. Each feature has a bold name, so `grep -n "Trip video" docs/notes/*.md` finds its paragraph; lines are long, so read one paragraph, not the file. When a feature changes, update its paragraph there; add a line here only for a new file or a rule everyone must know.

| File | Look here for |
|---|---|
| `docs/notes/cloud-functions.md` | Everything in `functions/src/`: AI generation, Gemini model and prompts, adult venues, stop types, wallet ↔ trips matching, shared bookings, email / calendar / smart import, calendar feed, Apple and Google Wallet, flight status, push, Algolia, tier sync, account deletion, destinations and heat map, friends on a trip, day-of assistant, wish list (TikTok, screenshots), tickets reminder, weather, make it yours, past trips from photos, trending, editorial seed, comments, private accounts, invite links, Year in Travel, covers, bio link page, trip sharing, place reviews, moderation, AI consent, Ask Nova, Sentry and funnel, referrals |
| `docs/notes/app-features.md` | Home, first five minutes and onboarding, bookings as stops, the trip map (routes, flyover, satellite, trip video, city by city), globe pins, multi-city route, dates, tours and tickets, trip extras (Before you go, eSIM, trains), golden hour and jet lag, reserve a table, packing / holidays / widget, notification routing, map load health |
| `docs/notes/services-and-hooks.md` | `services/` (session, push, places cache, offline, tier, oauth) and the `hooks/` table |
| `docs/notes/types-and-components.md` | `types/`, and components by folder: ui, feed, trip, wallet, profile, search, explore, moderation, legal, auth |
| `docs/notes/pro-and-gifts.md` | Free trial, offer codes, Android welcome gift, `gift-pro` |

**Rules from those notes that are easy to break without knowing them:**

- **Never store an enum value shipped apps don't know** (stop, reservation, loyalty types): old apps look it up in a map and crash. Trains and buses are `type: 'activity'` + `transitMode`.
- **Money:** any new AviationStack call goes through `flightPolling.ts` (100 calls a month). Never draw a keyed Google `…/media?key=` photo URL or publish one: save the key-less `photoUri`. Trip-map lines go through `buildPath`, so Directions isn't billed again.
- **Privacy:** a booking field is private until added to `SHARED_FIELDS`; stops never carry confirmation codes; `trips/{id}.collaborators` is server-written only; a photo's own coordinates are never stored; the email import token never goes on `users/{uid}`.
- **A new per-user collection, subcollection or Storage folder** must be added to `deleteAccount`.
- **A new screen showing other people's content** filters it with `useModeration()`.
- **A new Gemini callable** checks AI consent; run `node scripts/agent-eval.mjs` before changing Nova's model, prompt or schema.
- **A new notification type** goes in both `utils/notificationRoute.ts` and `functions/src/pushData.ts`.
- **A new persisted query key** is a deliberate change in `utils/offlineCache.ts`.
- **Never query another user's trips by `authorUid` alone:** one private trip fails the whole query.
- **Patches** in `patches/` (compressor, react-native-screens, apple-targets) are deliberate; re-make them when upgrading.

## Architecture

### Routing (Expo Router v6)

File-based routing under `app/`. App bundle ID: `com.supernovatravel.app`. React Native New Architecture is enabled.

```
app/
├── _layout.tsx                    # Root layout — auth listener, RevenueCat init, notification tap routing
├── (auth)/
│   ├── _layout.tsx
│   ├── welcome.tsx
│   ├── sign-in.tsx
│   ├── sign-up.tsx
│   ├── forgot-password.tsx
│   ├── complete-profile.tsx       # Gate: authenticated but no users/{uid} doc
│   └── onboarding.tsx             # 4-slide showcase after sign-up (onboardingSlides); sets users/{uid}.hasSeenOnboarding
├── (tabs)/
│   ├── _layout.tsx                # Tab bar: Home, Explore, Create, Search (globe), Profile
│   ├── index.tsx                  # Home landing page (header, Today card, coming up, Get inspired)
│   ├── explore.tsx
│   ├── create.tsx
│   ├── search.tsx
│   └── profile.tsx
├── (wallet)/
│   ├── _layout.tsx
│   ├── boarding-passes.tsx        # List
│   ├── boarding-pass/[id].tsx     # Detail
│   ├── boarding-pass/add.tsx      # Add form
│   ├── reservations.tsx           # List
│   ├── reservation/[id].tsx       # Detail
│   ├── loyalty.tsx                # List
│   ├── loyalty/[id].tsx           # Detail
│   └── loyalty/add.tsx            # Add form
├── trip/
│   ├── [id].tsx                   # Trip detail (modal)
│   ├── new.tsx                    # Manual trip wizard (modal)
│   ├── past.tsx                   # Add a trip you've taken: photos → review → save (modal)
│   ├── ai-generate.tsx            # AI generation form (modal)
│   └── ai-generating.tsx          # Generation loading screen → routes to trip/[id]
├── wishlist/save.tsx              # Save a shared TikTok post's places (modal)
├── wishlist/[id].tsx              # A saved post: cover, places, Watch on TikTok
├── destination/[slug].tsx         # Destination page (full-screen push): picks, travelers' trips, places to go, plan with AI
├── join/[token].tsx               # Trip invite link: preview + Join (modal)
├── year/[year].tsx                # Year in Travel story (full-screen, always dark)
├── feed.tsx                       # Full-screen feed (pushed from Explore's From travelers; ?start={postId})
├── post/[id].tsx                  # Post detail (modal)
├── user/[uid].tsx                 # Public profile (full-screen push)
├── settings.tsx                   # Theme toggle, account, sign out (modal)
└── paywall.tsx                    # RevenueCat paywall (modal)
```

**Auth routing is centralised in `app/_layout.tsx`** via a single `onAuthStateChanged` listener. On sign-in it calls `configureRevenueCat(uid)`, refreshes the Expo push token *if already granted* (it never prompts — see `services/push.ts`), fetches the user's `tier`, then `router.replace('/(tabs)')`. On sign-out: `router.replace('/(auth)/welcome')`. There is no route guard middleware.

`_layout.tsx` also mounts `useNotificationRouting()`, which sends a tapped notification to its screen. That listener must wait for the auth listener above: the `router.replace('/(tabs)')` on sign-in discards any navigation made before it, so a cold-start tap is **held** until the root navigator is mounted and auth has settled.

Path alias `@/` maps to the project root (see `tsconfig.json`).

### State Management

Three Zustand stores in `stores/`:
- `useAuthStore` — Firebase `User | null`, `tier: 'free' | 'pro' | 'business'`, initialization flag
- `useUserStore` — cached `UserProfile` (displayName, avatarUrl, bio, location, follower counts)
- `useThemeStore` — `mode: 'dark' | 'light' | 'system'` (default `'dark'`, versioned with a one-time migration — `utils/themeDefault.ts`) and `chosen`, persisted via AsyncStorage; `useTheme()` hook resolves `'system'` via `useColorScheme`

TanStack React Query (staleTime 2 min, 2 retries) wraps all Firestore reads. **No `onSnapshot` listeners in hooks** — use `getDocs`/`getDoc` only. Exception: post comments screen uses `onSnapshot` directly in a `useEffect`.

### Firebase

`services/firebase.ts` exports `auth`, `db`, `storage`, `functions` as named singletons (region: `us-central1`). Import these directly — never call `getAuth()` / `getFirestore()` elsewhere.

Firestore collections:
- `users/{uid}` — profile + `tier` + `expoPushTokens[]`; subcollections: `feed/`, `notifications/`, `savedTrips/`
- `posts/{postId}` — travel posts; subcollection `comments/`
- `trips/{tripId}` — itineraries; subcollections: `days/{dayId}`, `days/{dayId}/activities/{activityId}`, `private/budget` (the trip budget — **members only**, kept off the trip doc because every viewer can read that; `moveTripBudgetPrivate` moves budgets older apps still write onto the trip), `expenses/` and `packingItems/` (members only: owner + accepted invitees, `utils/tripAccess.ts` `isTripMember`; the Budget/Packing chips and screens show nothing else to anyone else), `routes/cache` (the trip map's routed legs — one doc, read by anyone who can see the trip, written only by owner/collaborators; see `useTripRoutes`)
- `follows/{docId}` — follow graph
- `boarding_passes/{passId}` — owner-only (`isOwner(resource.data.ownerUid)`)
- `reservations/{reservationId}` — owner-only
- `loyalty_programs/{programId}` — owner-only
- `usage_quotas/{uid}` — server-side Admin SDK only
- `destinations/{slug}` — the editorial destination catalog (seeded from `data/destinations.json`: centre, box, cover, vibes, popularity) plus daily aggregates (`topPlaces`, `itineraryCount`, `communityTripCount`). Read-only to clients
- `aggregates/heatmap` — the globe's heat points, **flattened** `[lng, lat, w, …]` with `stride: 3` (Firestore rejects nested arrays). Read-only to clients
- `reports/{reportId}` — create-only from client
- `users/{uid}/agentThreads/{surface}_{id}/messages` — Ask Nova conversations: owner reads/deletes, only the server writes, the owner may set `status`

**The `feed/` and `notifications/` subcollections are write-only from Cloud Functions.** `usage_quotas` is entirely server-side.

**Firestore security rules** (`firestore.rules`): public trips/posts are readable by all; boarding passes, reservations, and loyalty programs are owner-only; `usage_quotas` has no client access at all; `reports` is create-only from the client.

### Tier / Monetisation

The tier (`free | pro | business`) is fetched from Firestore `users/{uid}.tier` on every auth state change and stored in `useAuthStore`. RevenueCat (`react-native-purchases`) handles purchase flows — `usePurchases` wraps `Purchases.purchasePackage` and `Purchases.restorePurchases`. A `syncTier` Cloud Function (webhook) is expected to update `users/{uid}.tier` after a successful purchase; `useAuthStore.tier` is the authoritative runtime source.

Free tier: 1 AI-generated trip per **calendar month**; Pro: 30 a month fair use (enforced server-side via `usage_quotas`, `aiTripQuotaPolicy` in `functions/src/quotaUtils.ts`).

**Prices (2026-10-19, owner's call):** Pro **$4.99/month, $39.99/year, $149.99 lifetime** on both stores (was $2.99 / $23.99 / $99.99; Play from 2026-10-19, Apple scheduled for 2026-10-21 — Apple allows no same-day change), raised before any real marketing; existing subscribers keep their old price. No price is hard-coded in the app or the hosted paywall — change them in App Store Connect and Play Console only.

### Design System

All design tokens live in `constants/`:
- `colors.ts` — exports `DarkColors` and `LightColors`; `useTheme()` resolves the correct set. Brand: purple `#a78bfa`, pink `#f472b6`, blue `#60a5fa`. Accent: amber `#fbbf24`, teal `#34d399`. `colors.text.inverse` = text colour for branded (purple) surfaces.
- `typography.ts` — `FontSize`, `FontWeight`, `FontFamily`, `LineHeight`, `LetterSpacing`
- `spacing.ts` — `Spacing` (4px base), `BorderRadius`, `Shadow` (`Shadow.sm / .md / .lg` — purple-tinted)
- `icons.ts` — Phosphor icon + semantic color maps; import from here instead of hard-coding icon/color pairs:
  - `ACTIVITY_ICONS: Record<ActivityType, { Icon, color }>` — blue flights, purple hotels, pink restaurants, teal activities, amber transport, grey free time
  - `RESERVATION_ICONS: Record<ReservationType, { Icon, color }>`
  - `LOYALTY_ICONS: Record<LoyaltyProgram['programType'], { Icon, color }>`
  - `VISIBILITY_ICONS: Record<TripVisibility, { Icon, color }>`
  - `PAYWALL_FEATURE_ICONS: Array<{ Icon, color, label, description }>` — the Pro features the paywall sells (only ones Pro actually unlocks)
  - `TAB_ICONS: Record<string, PhosphorIcon>` — tab bar icons (Create tab uses a gradient `+` circle, not an icon)
  - `PhosphorIcon` — re-exported `Icon` type from `phosphor-react-native`

**iPad / large screens** (`utils/layout.ts`, `hooks/useLayout`, `components/layout/ReadingColumn`): `supportsTablet` is on, so App Review runs the app on iPad. `isLargeScreen` = `min(width, height) >= 550` (Split View / Slide Over stay phone). `useLayout()` gives `columns` (Explore grids 2/3/4), `galleryColumns` (profile posts 3/4/5), `cardListColumns` (profile trip lists 1/2/3), `feedWidth` (always the full window width — the feed card is full-bleed on every size; it used to cap large screens at a centred 9:16 column, which cropped 4:3 landscape stills *harder* than full bleed and left pure-black gutters, see `feedColumnWidth`), and `contentColumn` (700pt reading measure). Full-screen form/list routes get the column via navigator `screenLayout` + `usesReadingColumn()` — add a new full-screen route there, not inside the screen. Modal routes need nothing: iOS shows them as a ~700pt sheet on iPad. RN `<Modal>`s that aren't transparent sheets should use `presentationStyle={isLarge ? 'pageSheet' : undefined}`. Any width cap must be wider than an iPhone's content area so phones stay identical; tests pin the phone values.

**`NSLocationWhenInUseUsageDescription` must stay in `app.json`**, even though the app never requests location and no screen enables a user-location layer. `@rnmapbox/maps` links CoreLocation (its own `ios/install.md` says to add the key), so Apple's static analysis sees the API reference and rejects the upload with **ITMS-90683** without it. Removing it as "unused" is a mistake already made once — build 4 was delivered with that warning. It does **not** contradict the App Review note that the app never requests device location: a purpose string declares what the binary *could* ask for, not what it does.

**Platform handling**: iOS tab bar and translucent surfaces use `BlurView`; Android uses solid `rgba(10,10,26,0.95)`. Follow this pattern for any frosted-glass UI.

**List performance**: Use `@shopify/flash-list` (`FlashList`) instead of `FlatList` for all scrollable lists. `react-native-draggable-flatlist` is available for drag-to-reorder (e.g., trip activity ordering).

## UI/UX Design Philosophy

**Before writing ANY user-facing UI, read `.claude/skills/supernova-design/SKILL.md` and run its
pre-ship checklist.** That skill is the authority; this section is the summary. UI shipped without
running the checklist is not done.

### The direction: light editorial

**Dark is the default since 1.0.5** (the owner's call, 2026-10-11; `utils/themeDefault.ts`): new installs start dark, settings saved before 1.0.5 were switched to dark once, and a theme picked in Settings (`useThemeStore.chosen`) is never overridden. Light stays a full alternative — every screen must look right in both. The palettes, type and rules below are unchanged; what follows describes the light theme's intent, and the dark theme is the same design on dark tokens.

Supernova is a **light, warm, editorial travel app where photography is the hero.** Think a printed
travel magazine — generous whitespace, confident type, photos that breathe. Dark is reserved
exclusively for **immersive moments**: the Mapbox globe/trip map, the splash screen, and the
AI-generating screen. Those earn darkness; a settings list does not.

Rationale: dark-navy-with-a-purple-gradient is the default aesthetic of every AI-generated app. It's
forgiving — it hides bad spacing and weak type. Light is harder, which is why it reads as designed.
And travel photography needs whitespace the way a painting needs a gallery wall.

### Hard rules (violating any of these is a bug, not a preference)

1. **No emoji. Ever.** Phosphor icons only, from `constants/icons.ts` where a semantic map exists.
   Duotone for semantic/type icons; bold/regular for small utility icons (X, Plus, chevrons).
2. **No dashed borders on actions.** Dashed = dropzone semantics. It reads as a wireframe.
3. **One primary action per screen.** Everything else is secondary or a text link. Three
   identical-weight buttons means the screen has no hierarchy.
4. **Every empty state = icon + title + description + action.** "No activities yet" in grey is not
   an empty state. Name the space and invite: "Start your first day."
5. **Photos lead** on any place/trip/post screen.
6. **Motion on every state change** — house spring `tension: 65, friction: 11`.
7. **Haptics** — `Light` on nav/select, `Medium` on create/add/destructive.
8. **Touch targets ≥44pt; body contrast ≥4.5:1; icon buttons need `accessibilityLabel`.**

### Palette

**Light chrome (default — all app surfaces).** Warm neutrals, never clinical white:

| Token | Value | Use |
|---|---|---|
| Canvas | `#FBF9F5` | Page background |
| Surface | `#FFFFFF` | Cards, sheets |
| Sunken | `#F0EAE0` | Chips, inset areas |
| Hairline | `#E5DDD2` | Dividers (0.5px) |
| Text primary | `#1F1C19` | Headings, body |
| Text secondary | `#6B6157` | Supporting copy |
| Text muted | `#9A8F82` | Metadata, eyebrow labels |
| Text disabled | `#C4B8A8` | Empty-state icons |

**Primary action:** near-black `#1F1C19` with `#FBF9F5` text. Confident, not shouty. Do NOT make
every CTA a purple gradient — that's the AI-default tell.

**Brand accent — sparingly.** The star's violet→pink gradient is a *jewel against neutrals*, not
wallpaper. Reserve for: the star mark, active/selected states, and at most one hero CTA per flow
(e.g. "Generate with AI"). Purple `#7F77DD` · Pink `#D4537E`.

**Semantic:** keep `ACTIVITY_ICONS` (blue flights, purple hotels, pink restaurants, teal activities,
amber transport). On light, use the color for the icon and a ~10% tint for its bubble.

**Dark — immersive moments ONLY** (globe/trip map, splash, AI-generating): Void `#0B0A12` · Elevated
`#171422` · Hairline `#26232E` · Text `#F5F3F9` / `#9C95AD`. The light→dark transition is a
signature moment — fade/scale it, never hard-cut.

### Typography

| Role | Size | Weight | Notes |
|---|---|---|---|
| Screen title | 26–30 | 500–600 | Tight tracking (`-0.02em`) |
| Section head | 17 | 500 | |
| Body | 15 | 400 | `lineHeight: 1.5` |
| Eyebrow / meta | 11 | 500 | Uppercase, letterspaced `0.08em`, muted |
| Caption | 12–13 | 400 | Muted |

**The eyebrow label is the editorial signature** — small, tracked-out, muted, sitting above a big
title (`JUL 25 – 30 · 6 DAYS` above `Trip to Pacific Beach`). This single pattern does more for the
editorial feel than anything else. Sentence case everywhere; never Title Case buttons.

### Spacing & shape

Screen margins **≥20px** (generosity is the point). Card radius 16–20px; buttons/chips 12px or full
pill. Vertical rhythm 8/12/16/20/32. Hairlines `0.5px`. Align **optically**, not just
mathematically.

### Copy voice

Sentence case, contractions, verb-first. Buttons name the verb ("Find a place", not "Submit").
Empty states invite, never apologize. Errors say what happened and what to do. Skip
"successfully", "please", "simply", "just", and exclamation marks.

### Anti-patterns — the AI-generated tells

Dark navy + purple gradient on everything · decorative glassmorphism · gradient on every button ·
emoji as icons · dashed placeholder boxes shipped as real UI · three equal-weight buttons in a row ·
grey "No items yet" as an empty state · perfectly even spacing with no rhythm · cards with borders
AND shadows AND fills.

## Architecture Rules

These rules apply to ALL new code:

1. **No direct Gemini / secret API calls from client** — Cloud Function proxy only
2. **No `onSnapshot` in TanStack Query hooks** — use `getDocs`/`getDoc`. Exception: post comments
3. **All components use `const { colors } = useTheme()`** — never import `DarkColors`/`LightColors` directly, except in always-dark screens: the Mapbox globe/trip map (`app/(tabs)/search.tsx`, `components/trip/TripMapView`), the splash screen (`SplashOverlay`), the AI-generating screens (`AiGeneratingAnimation`, `app/trip/ai-generating.tsx`), the past-trip building/saving step (`app/trip/past.tsx`), Year in Travel (`app/year/[year].tsx`, `components/yearInTravel/*`), `TripStoryCard` (a shared image), `BoardingPassCard` (kept dark deliberately — a boarding pass is a physical-object skeuomorph, not app chrome), and the **auth reveal-transition screens** (`welcome`, `sign-in`, `sign-up`, `complete-profile`), which pin a dark overlay that fades out on first mount to continue the splash palette — all four have always done this; the rule previously omitted them
4. **`StyleSheet.create` is module-level** — it cannot call `useTheme()`. Dynamic/theme-dependent colors go in **inline styles only**, not inside `StyleSheet.create`
5. **`LinearGradient` colors prop** must be typed as `[string, string]`, not `string[]`
6. **`useCallback`** required for all event handlers passed as props to child components
7. **Import `auth`, `db`, `storage`, `functions` from `services/firebase`** — never call `getAuth()`/`getFirestore()` elsewhere
8. **Algolia Search-Only Key on client** — `EXPO_PUBLIC_ALGOLIA_SEARCH_KEY` is read-only. Admin key stays in Cloud Functions only
9. **`@/` path alias** for all imports (maps to project root via `tsconfig.json`)
10. **Haptics**: `expo-haptics` for tap feedback — `Light` on tab press, `Medium` on follow/create actions
11. **Icon + color pairs**: always pull from `constants/icons.ts` maps (`ACTIVITY_ICONS`, `RESERVATION_ICONS`, etc.) — never hard-code icon components or hex colors for typed entities inline. **Stop icons go through `activityIcon(type)`**, which falls back for a type the app doesn't know — indexing `ACTIVITY_ICONS[type]` directly crashed the trip screen on a bad type (2026-10-31). **Never store an enum value shipped apps don't know** (stop types, reservation types, loyalty types): add a field beside an old value instead, and validate on the server
12. **Lists**: use `FlashList` from `@shopify/flash-list` — not `FlatList` — for all scrollable content lists
13. **`TripActivity.startTime` / `endTime`** are wall-clock strings (`"14:30"`), not Firestore Timestamps — never coerce them to Date objects
14. **Every keyboard needs a way down.** Any scrollable that shares a screen with a `TextInput` sets `keyboardDismissMode="on-drag"` — `ScrollView`, `FlashList`, RNGH's `GestureScrollView`, and `NestableScrollContainer` (`react-native-draggable-flatlist`) all take it. Pair it with `keyboardShouldPersistTaps="handled"` where taps land on results: the two solve opposite halves of the problem, the first dismissing on drag and the second keeping the tap from being swallowed. A screen with **no** scrollable wraps its content in `DismissKeyboardView` instead, since there is nothing to drag. This is not optional — search results were rendering underneath a keyboard that could not be dismissed, and number-pad fields have no return key at all. **Forms also need the focused field above the keyboard:** a full-screen form's scroll view sets `automaticallyAdjustKeyboardInsets` (iOS) rather than sitting in a padding `KeyboardAvoidingView`, which shrank the screen but never scrolled to the field — people typed into Additional preferences blind. **On Android that prop does nothing** (iOS-only, and the app is edge-to-edge since SDK 54, so the window no longer shrinks): wrap the form's scroll view in `components/ui/KeyboardLift` (padding `KeyboardAvoidingView`, Android only — Android's own scroll view then brings the focused field up; works for ScrollView, FlashList and `NestableScrollContainer`). Done for all 14 full-screen forms (2026-11-05); the two edit sheets have their own `height` behavior Bottom sheets keep `KeyboardAvoidingView`, since it lifts the sheet itself
15. **`router.dismissAll()`, not `navigate`, to finish a modal flow.** Eleven root routes are `presentation: 'modal'`, and route navigation does not unwind the modal stack — `navigate('/')` from two modals deep switches the tab *behind* the cards and leaves them on screen. Use `if (router.canDismiss()) router.dismissAll()` then navigate to the destination tab

**Testing note:** there is no React Native component-testing library in this project. Every test in `__tests__/` is a pure-function test. Push logic out of components into `utils/` or `services/` to make it testable rather than adding a renderer.
