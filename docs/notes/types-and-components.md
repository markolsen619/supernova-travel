# Types and components

Domain types and the component inventory. Moved word for word from `CLAUDE.md` on 2026-12-23. Keep it current like `CLAUDE.md` itself.

### TypeScript Types (`types/`)

`types/index.ts` — all core domain types:

| Type/Interface | Description |
|---|---|
| `Tier` | `'free' \| 'pro' \| 'business'` |
| `ThemeMode` | `'dark' \| 'light' \| 'system'` |
| `UserProfile` | uid, displayName, username, avatarUrl, bio, location, follower/following/tripsCount, tier, createdAt |
| `Post` | travel post with authorUid, caption, mediaType, mediaUrl, placeName/placeId/lat/lng, likesCount, commentsCount, tags |
| `Comment` | authorUid, text, createdAt |
| `Trip` | title, destination (name/placeId/lat/lng/countryCode), visibility, collaborators[], isAiGenerated, status, tags, likesCount, savesCount |
| `TripWithDays` | `Trip` extended with `days: TripDay[]` |
| `TripDay` | dayNumber, date, title, notes, activities[] (loaded from subcollection client-side) |
| `TripActivity` | type (ActivityType), title, placeId, startTime/endTime (wall-clock strings, NOT Timestamps — **never preset**: AI itineraries are written without them since 2026-10-09, `order` is the plan; the stop shows `utils/stopTime` = your time, else the matched booking's `time` / train departure), durationMinutes, notes, bookingRef, cost, currency, mediaUrls, order |
| `ActivityType` | `'flight' \| 'hotel' \| 'restaurant' \| 'activity' \| 'transport' \| 'free'` |
| `TripStatus` | `'planning' \| 'active' \| 'completed'` |
| `TripVisibility` | `'public' \| 'followers' \| 'private'` |
| `BoardingPass` | airline, flightNumber, origin/destination (IATA codes), departureTime/arrivalTime (ISO 8601), seat, gate, barcode, status |
| `BoardingPassStatus` | `'upcoming' \| 'checked_in' \| 'boarded' \| 'completed' \| 'cancelled'` |
| `Reservation` | type (ReservationType), title, confirmationCode, checkIn/checkOut (ISO 8601 date), `time` ("HH:MM" as printed, restaurant/activity/show — parsed from confirmations, entered on the form) |
| `ReservationType` | `'hotel' \| 'airbnb' \| 'rental_car' \| 'restaurant' \| 'activity'` |
| `LoyaltyProgram` | programType, programName, memberNumber, balance, unit, tier, expiryDate, isManual |
| `LoyaltyUnit` | `'miles' \| 'points' \| 'nights' \| 'segments'` |
| `LoyaltyTier` | `'standard' \| 'silver' \| 'gold' \| 'platinum' \| 'diamond'` |
| `CreateTripInput` / `UpdateTripInput` | mutation input shapes. `UpdateTripInput.destination` (optional) exists specifically so `useTripCoverResolver` can persist a grounded placeId/lat/lng/countryCode back onto an AI trip whose destination started as a name only |

`types/ai.ts` — AI generation types:
- `TravelStyle`: `'adventure' | 'luxury' | 'budget' | 'family' | 'cultural'`
- `GenerateTripRequest`: destination, countryCode, startDate/endDate (ISO string | null), durationDays, travelStyle, mustSee[], preferences

UI primitives in `components/ui/`:
- `Button` — the only way to draw a button (don't hand-draw one with `brand.purple`: it matches in dark and is wrong in light). Variants `primary` (near-black in light, purple in dark), `hero` (gradient, one per flow), `secondary`, `ghost`, `danger`; sizes `sm | md | lg`; `loading`, `icon`, `haptic="none"` when the handler fires its own, `accessibilityLabel` when the label is ambiguous. It sets its own accessibility role and state
- **Sheet background** — `SheetSurface` + `SheetHandle` (`components/ui/SheetSurface.tsx`): frosted dark on the dark palette and over maps, solid card in light. Pass the same `colors` as the content. Never draw `BlurView tint="dark"` in a sheet: in light mode the text is near-black too
- **Failed loads and actions** (2026-12-24) — `LoadErrorState` with `utils/loadFailed.ts` for a query with nothing to show (offline queries pause: `isLoading` and `isError` are both false). A mutation with `meta: { failure: "Couldn't …" }` gets an alert from the MutationCache in `app/_layout.tsx`; leave it out when the screen shows its own error, or people get two. Show a caught error through `errorForPeople`, never `e.message`
- `GlassCard` — `BlurView` frosted glass with configurable `intensity`
- `Avatar` — sizes: `xs | sm | md | lg | xl`; props: `uri?`, `name`, `size`
- `Badge` — pill/tag component
- `TypeIconBubble` — 44×24 icon bubble for activity/reservation type; uses `ACTIVITY_ICONS`/`RESERVATION_ICONS` maps
- `DismissKeyboardView` — a `View` whose empty space dismisses the keyboard on tap. For screens with no scrollable to drag (see Architecture Rule 14). Inner touchables are unaffected; it is `accessible={false}` so VoiceOver doesn't read it as one screen-sized button. When the container it replaces used `gap`, move the `gap` onto this wrapper or the spacing collapses

Feed components in `components/feed/`:
- `FeedCard` — travel post card (photo/video + author metadata, like/comment counts)
- `FeedActions` — like, comment, and save buttons row
- `FeedPhoto` — every feed photo (expo-image, disk cache, `recyclingKey`; a quiet photo mark while loading, "Couldn't load this photo · Tap to try again" on failure — the old RN `Image` on a black card made slow and broken photos look the same). **Photos are re-encoded before upload** (`services/postMedia.ts` `webJpeg`, rules in `utils/photoUpload.ts`): JPEG, long side ≤ 2048, quality 0.8, no metadata. Until 2026-10-23 they went up as picked — 11 of 45 were HEIC (black on Android), median 3.5 MB, and 8 carried GPS; all 45 were converted that day by a one-off script (originals kept at their old paths)
- `VideoPlayer` — feed clips on `expo-video` (`expo-av` is gone): the cover (`thumbnailUrl`) shows until the first frame, plays only while its card is active, muted by `stores/useFeedSoundStore` (muted until the speaker is tapped, held while scrolling, not persisted), landscape (`aspect > 1.05`) shown whole over a blurred cover. Also used by the post screen
- **Video posts** (spec `docs/superpowers/specs/2026-10-10-video-posts-design.md`; rules in `utils/videoPost.ts`): Add to feed → `app/post/create-video.tsx` (iOS picker trims to 60 s — up to a minute since 2026-10-26, so a trip recap posts as-is) → `useCreatePost.createVideoPost`: `react-native-compressor` 1.19.x (720p, ~2.5 Mbps; 2.x needs Nitro) → cover via `expo-video-thumbnails` → both uploaded to `posts/{uid}/videos/` → **the post doc last**, so a failed upload never leaves a broken post. Doc: `mediaType 'video'`, `mediaUrl` = mp4 (older apps' feeds play it), `mediaUrls: [cover]` (older post screens show it), `thumbnailUrl`, `durationSec`, `aspect` — **the aspect comes from the cover frame, not the asset**, since iPhone portrait clips are often stored sideways with a rotation flag. Grids use `gridImageUrl` (an `Image` can't draw an mp4; 1.0.4 and older show a blank tile). Rules: Storage video ≤ 40 MB, posts `durationSec ≤ 61`. **`patches/react-native-compressor+1.19.4.patch` (patch-package, `postinstall`) strips the filming location** from compressed clips on iOS and Android — the library copies it on purpose and post URLs are public; re-make the patch when upgrading the compressor. Playback (`utils/videoPlayback.ts`): a clip plays only on the active card of a focused screen in a foreground app, with `audioMixingMode: 'auto'` so a muted clip never stops the person's music

Trip components in `components/trip/`:
- `TripCard` — trip preview card for grids and lists. `author?: {name, avatarUrl}` and `fallbackCoverUrl?` are both resolved by the caller and passed in — the card itself never fetches on render (a profile fetch or Places call inside a list-cell render would be a cost/perf footgun). Omit `author` to show no author row at all rather than a fake "Traveler" placeholder
- `DayTimeline` — day-by-day itinerary timeline visualization
- `ActivityItem` — individual activity row (uses `ACTIVITY_ICONS` for type icon + color)
- `AiPromptForm` — AI generation form: destination, dates, travel style (`TravelStyle`), must-see, free-text preferences
- `AiGeneratingAnimation` — loading animation during AI generation (always-dark, does not use `useTheme`): the brand star inside a progress ring (`react-native-svg`) that eases towards ~90% (`progressAt`) and fills + bursts when the trip is ready. `app/trip/ai-generating.tsx` tells the wait as a story (`utils/generatingStory.ts`: ten steps over ~90 s naming the city and styles — the old screen ran out after 9 s and sat on "Finalising" for minutes), rotates "while you wait" cards every 6 s (catalog top places, then app tips), drifts the catalog cover behind (no Places cost), and on success fills the ring, Success haptic, 900 ms, then the trip

Wallet components in `components/wallet/`:
- `BoardingPassCard` — always-dark physical boarding pass card (`#1a1035 → #0f0a2a` gradient)
- `BarcodeDisplay` — QR code via `react-native-qrcode-svg` on white background (scanner constraint)
- `ReservationCard` — list row with `TypeIconBubble` (44×24), title, confirmation code, check-in date
- `LoyaltyCard` — full-width card with `PointsBalance` and inline Phosphor type icon
- `PointsBalance` — formatted balance with `Intl.NumberFormat`, tier badge

Profile components in `components/profile/`:
- `EditProfileSheet` — RN `Modal` (`pageSheet`) for editing display name, bio, location
- `PostsGrid`, `TripsGrid`, `SavedGrid` — profile tab content, used by both the public profile (`app/user/[uid].tsx`) and (for Trips) the owner's own profile tab. `SavedGrid` renders real data only for your own profile (`users/{uid}/savedTrips` is owner-only per Firestore rules) — an honest "private" state otherwise. `TripsGrid` is a thin wrapper around `components/explore/TripGrid`

Search components in `components/search/`:
- `UserResult` — user search result item
- `TripResult` — trip search result item
- `PlaceResult` — Google Places search result item

Explore components in `components/explore/`:
- `UserSuggestion` — suggested user card
- `DestinationCard` — a catalog destination in the Explore grid: tall stored cover photo, eyebrow (`PORTUGAL · 4 TRIPS`), name. Never calls Places
- `FilterChips` — one-select chip row (Explore's region and vibe rows); selected = near-black fill
- `TripGrid` — grid layout for trip cards

Search adds `components/search/DestinationResult` — a catalog destination row in the globe's (always-dark) search sheet, listed above Google results via `matchDestinations`

Moderation (`components/moderation/`, `utils/moderation.ts`, `utils/contentFilter.ts`) — App Store 1.2 for user-generated content:
- `useContentActions()` — `{ openActions, reportSheet, unblock }`. `openActions({ target, ownerName, anchor })` shows Report / Block (native action sheet on iOS, anchored for iPad); render `reportSheet` once per screen. No-op on your own content
- `ReportSheet` — reason picker, then offers to block. Reporting hides the item for the reporter immediately
- **Every list or screen that shows someone else's content must filter it** with `useModeration()` + `filterVisible`/`isContentVisible` (blocked author, reported by you, or `moderationHidden`). Done in feed, post detail + comments, profiles, trips, Explore, Search (Algolia doesn't know about blocks), notifications, and DMs. A new surface that skips this shows blocked users' content
- `containsObjectionableText()` runs before captions, comments, messages, trip titles, profile fields, and usernames are saved. Slurs, sexual terms, self-harm incitement only — not everyday profanity. Check travel false positives (Niger, Scunthorpe, #foodporn) in its tests when adding terms
- State: `users/{uid}/blocked/{uid}`, `users/{uid}/hidden/{contentKey}`, loaded into `useModerationStore` by `hydrateSession`

Legal (`components/legal/`, `constants/legal.ts`):
- `LegalLinks` — "Terms of use · Privacy policy" as two 44pt tap targets opening in-app browser; takes `color` so pinned-dark screens can use it. On the paywall, welcome, and (as rows) Settings → About. App Store 3.1.2 needs these wherever a subscription is sold. Terms = `hosting/terms.html` (community guidelines + zero tolerance, incorporates Apple's standard EULA); privacy = `hosting/privacy.html`; both served from `supernova-a2125.web.app` via Firebase Hosting (`firebase deploy --only hosting`)

Other components:
- `components/SplashOverlay` — overlay shown during app initialization (before auth resolves)
- `components/paywall/PaywallFeatureList` — pro tier features list; driven by `PAYWALL_FEATURE_ICONS`

### Auth components (`components/auth/`)

- `UsernameField` — username input with debounced (500ms) live availability check. Props `{ value, onChangeText, onValidityChange, onBlockingChange?, forUid? }`. **`onValidityChange` and `onBlockingChange` are different questions:** `valid` asks "proven available?" (pristine = false), `blocking` asks "actively wrong or pending?" (pristine = false). A submit button gating on `valid` is dead on a fresh form; gate on `blocking`. Pass `forUid` when the user already has a uid, or they'll be told their own username is taken
- `BirthdayField` — date picker plus the 13+ gate; renders its under-13 message inline at selection time. Props `{ value, onChange, onValidityChange }`
- `SocialAuthButtons` — divider plus the Google and Sign in with Apple buttons (Apple shown when `isAppleAuthAvailable()`, i.e. iOS); owns its error inline
