# Location on a trip (step 1: while the app is open)

**Status:** design approved in conversation (2026-11-13); spec for review.

## Why

The owner asked: should the app use location during a trip, to make notifications less annoying and to show followers where you are?

What was agreed:
- **Use location during a trip, to make the app easier to use** — not notifications. The owner's rule: **"I don't want the app bugging users, but it should be easy for them to use."**
- **Followers still see the itinerary city only** (Friends on a trip, unchanged). Precise location is never shown to followers.
- **Out of scope for now:**
  - **Background alerts** (step 2, only if step 1 shows demand).
  - **Live location for trip members** (a possible later step).

**Running cost:** about $0. Everything is decided on the phone. The one exception is Pro's leave-by drive time: one Mapbox lookup on flight day, free up to 100,000 a month.

## Rules that keep it quiet (fixed)

These rules are binding. Any feature below that would break one is wrong.

1. **No notifications.** Nothing in this feature sends a push or a local notification.
2. **Only on a trip day.**
   - The app reads location only when today falls on one of the user's trips (own or joined, dated) **and** the switch is on.
   - Outside a trip day, location is never read, even with the permission granted.
3. **One location line at most** on Home's Today card, and one on today's part of the trip page.
4. **Dismissed means gone.** A dismissed "You're at …" prompt (per stop) or "Near you" line (per saved place) never returns on that trip.
5. **Near you is capped:** at most **2** wish-list lines shown per calendar day.
6. **The offer is shown at most twice ever**, once per trip. After two declines it never appears again; the Settings switch still works.
7. **No guessing.**
   - Distances and prompts appear only with a fresh reading, at most 2 minutes old.
   - The reading must also be accurate to ≤ 150 m.
   - Otherwise the screen looks exactly as it does today.

## Turning it on

**The offer:**
- On a trip day, if location is neither on nor declined for this trip, the Today card shows one line: **"See how far your next stop is and check in with a tap · Turn on location"**, with an ✕.
- **Turn on** shows the system permission prompt ("While Using" only).
  - **Allowed:** the switch turns on.
  - **Denied:** counts as a decline.
- **✕** counts as a decline. Either way, the offer isn't shown again on this trip. A second decline on any trip ends the offer for good (rule 6).

**Settings → Privacy → "Use location on trips"** (off until turned on):
- Turning it on asks for the permission if it hasn't been asked yet.
- If the permission was refused in the system settings, the switch opens the system settings instead.
- Turning it off stops all readings at once.

**The system prompt's text (iOS `NSLocationWhenInUseUsageDescription`):** *"Supernova uses your location during a trip to show how far your next stop is and let you check in with a tap."*
- The key already exists for Mapbox (ITMS-90683), so it gets this wording.
- The Android permission rationale gets the same text.

**Where the state lives:**
- The switch, offer count, per-trip declines and dismissals are kept in **phone storage** (AsyncStorage), per uid.
- They're **wiped on sign-out** with the other per-account phone state.
- The server never learns any of them.

## What the traveler sees

All of this applies only on a trip day, with the switch on and a fresh reading.

### 1. "You're at …" (one-tap visited)

- **When it shows:**
  - You're within **100 m** of one of **today's** stops.
  - The stop has a position, isn't visited, and is a **sight or restaurant** (`activity` / `restaurant`).
  - Hotels, transport, flights and free time never prompt.
- **What it says:** **"You're at {stop name} · Mark visited"**, on the Today card and in today's part of the trip page. If several stops qualify, the nearest one wins.
- **Mark visited** runs the existing visited write (`visited: true`, `visitedAt` server time), the same as the manual button. The line then disappears, and the next stop moves on as it does today.
- **✕** dismisses it for that stop (rule 4).

### 2. Next stop distance

- The Today card's next stop row, and the next stop in today's part of the trip page, gain a muted label:
  - **"~N min walk"** up to 2 km;
  - **"X.X km"** up to 25 km;
  - nothing beyond that.
- **Walking estimate:** straight-line distance × 1.3 at 4.8 km/h, rounded to whole minutes, minimum 1.
- **Which stop is "next":** the existing rule (the next unvisited stop).

### 3. Wish-list places near you

- **When it shows:**
  - A place from the user's wish list is within **500 m**.
  - It isn't already a stop on this trip, isn't dismissed, and the day's cap isn't reached.
  - **"You're at …" takes priority** (rule 3).
- **What it says:** **"Near you: {place}, from your wish list · Add to today"**.
- **Add to today** uses the existing smart add, restricted to today's day: best spot in today's order, with the usual banner and Undo.
- **Counting toward the cap:** a line counts once when first shown, per place per day.
- **✕** dismisses it for the trip.

### 4. Leave for the airport, from where you are (Pro)

- **When:** Home's flight card on departure day, within 6 h of departure, for Pro.
- **The time:** departure − (**the server's `dayOf.bufferMin`** + drive minutes from here).
  - The drive time comes from Mapbox Directions `driving-traffic`, called from the phone with the app's public token (`EXPO_PUBLIC_MAPBOX_TOKEN`).
  - It's one request per pass, reused for 15 minutes.
- **Display:** "Leave by {time}" on the origin airport's clock, like today's line.
- **Falls back to today's hotel-based `leaveByLine`** when:
  - the lookup fails;
  - there's no fresh reading;
  - there's no `bufferMin`;
  - the stamp is for another departure.
- **Only Home's line changes.** The push and the server are unchanged.

### The widget

- Unchanged: next stop name and time, no distance.
- It can't know your position without background location, and a stale distance would mislead.

## How it's built

**`utils/tripLocation.ts`** (pure, unit-tested):
- `metersBetween`;
- `atStopPrompt(stops, position, dismissed)`;
- `distanceLabel(meters)`;
- `nearbyWish(saves, tripStops, position, dismissed, shownToday)`;
- `offerState(declines, tripId, enabled)`;
- `isTripDay(trips, today)`;
- `readingUsable(reading, nowMs)` (age ≤ 2 min, accuracy ≤ 150 m).

**`utils/dayOf.ts`:** gains `leaveByFromHere(pass, driveMin, nowMs)`, which uses the stamp's `bufferMin` and is pure.

**`services/location.ts`:**
- Wraps `expo-location`: permission status, the request, and one `getCurrentPositionAsync` (balanced accuracy).
- **Readings are taken only** when the switch is on and it's a trip day: when Home or the trip page gains focus, and when the app returns to the foreground.
- A reading is shared for 2 minutes. Readings are **never stored to disk and never sent to our server**.

**`services/locationPrefs.ts`:** the switch, declines and dismissals in AsyncStorage, keyed by uid, plus a wipe on sign-out.

**`services/driveTime.ts`:** the Mapbox driving-time request (15-minute cache in memory).

**`hooks/useTripLocation`:** one hook giving the Today card, trip page and flight card the same `{ position, offer, enable, decline, dismiss }`.

**UI:**
- `components/location/LocationLine`, one line component with ✕ and its action, used for the offer, "You're at" and "Near you". Lines spring in, like the other Home lines.
- The distance label in the stop rows.
- The Settings switch.
- Haptics: Light on ✕, Medium on Mark visited / Add to today.

**Config:**
- `expo-location` config plugin, iOS "While Using" text only.
- Android: `ACCESS_COARSE_LOCATION` / `ACCESS_FINE_LOCATION`, **background location explicitly blocked** (`isAndroidBackgroundLocationEnabled: false`, and `ACCESS_BACKGROUND_LOCATION` removed).

**No server, rules or index changes.**

## Privacy and store disclosures

- **Privacy policy:** a paragraph covering three points.
  - During a trip, if you turn it on, the app uses your location on your phone to show distances and visited prompts.
  - It isn't sent to Supernova or shown to anyone.
  - For Pro's leave-by time, your position is sent to Mapbox to get a drive time.
- **Apple App Privacy:** Precise Location — App Functionality, **not linked to you, not used for tracking**. Declared because of the Mapbox lookup.
- **Play Data safety:** Location → precise, app functionality, not shared for other purposes, optional.
- **App Review notes:** replace "LOCATION: Never requested." with how it's used, that it's only requested after the user taps Turn on during a trip, and that it's while-using only.

## Release

- Native module and permission, so a store build with **version 1.3.0**.
- Privacy policy (Hosting deploy) and store disclosures before submitting.

## Testing

**Pure tests:**
- `atStopPrompt`: 100 m edge, type filter, visited/dismissed, nearest wins.
- `distanceLabel`: walk/km/none edges, minimum 1 min.
- `nearbyWish`: 500 m, on-trip exclusion, dismissed, daily cap 2.
- `offerState`: per-trip decline, two declines end it, switch on.
- `isTripDay`: undated trips, joined trips, first and last day.
- `readingUsable`: age and accuracy.
- `leaveByFromHere`: buffer from stamp, stale stamp falls back.
- **The quiet rules:** nothing outside a trip day, at most one line, priority of "You're at" over "Near you".

**Device checks, both platforms:**
- the permission flow (allow, deny, settings-off);
- the Settings switch;
- one walk past a stop;
- that no background-location permission appears in Android's app info.
