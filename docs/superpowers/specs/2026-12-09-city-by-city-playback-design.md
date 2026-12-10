# City-by-city playback for multi-city trips

**Status:** design approved in conversation (2026-12-09); spec for review.

## Why

The owner's first full test trip was **European Christmas Markets by Rail** (`trips/NEfkwEO3AmnR56MhqFNs`, followers-only, 2026-11-18 → 12-05):

- 7 cities and 5 countries, all linked by train: Prague 3n → Budapest 3n → Vienna 2n → Salzburg 2n → Munich 3n → Cologne 2n → Amsterdam 2n.
- 17 days and 114 stops.
- 73 place reviews carrying **127 photos**, all in place reviews, none in stop journals. Per city: Prague 34, Budapest 45, Vienna 3, Salzburg 12, Munich 12, Cologne 14, Amsterdam 7.

The stop-by-stop flyover (flyover director) is far too long for a trip like that.

The owner's ask: zoom into the first city and show a slideshow of 4–5 of its photos. Then follow the train to the next city and do the same, for the whole trip. Single-city trips (e.g. New York) keep today's playback.

What was decided:
- **Which trips:** **2 or more cities** play city by city (option A).
- **How legs are drawn:** each leg uses **how they actually travelled**, taken from the travellers' bookings: plane, train, bus or ferry. With no booking it falls back to **car**.
- **Who sees it:** the server stores **only each leg's mode**, so every viewer (followers, public) sees the same correct playback (option A).
- **Thin cities:** a city with few photos shows what it has. A city with none gets a short circle over it with a summary card (option A).

## What the viewer sees

**Applies to:**
- Trips with **≥ 2 cities**: the destination plus `additionalDestinations`.
- Both playback and the recorded trip video.
- Single-city trips are unchanged (the flyover director).

**Opening (3 s):**
- The whole route framed from above, every leg drawn in its mode's style.
- Eyebrow **"{N} CITIES · {M} COUNTRIES · {D} DAYS"** over the trip title.
- When the trip has a single country, the eyebrow drops "· {M} COUNTRIES".

**Each city, in route order:**
1. **Arrive (3 s):**
   - The camera flies down into the city: zoom ~12.5, pitch ~45°, centred on the city's stops (else its centre).
   - Card **"{CITY} · {COUNTRY} · {n} NIGHT(S)"**. The last city, with no nights, reads "{CITY} · {COUNTRY}".
2. **Slideshow:**
   - **Pacing:** up to **5** photos, **2.5 s** each, shown as framed prints over the map like `FilmOverlay`'s.
   - **Captions:** each print's caption is the place's name.
   - **Camera:** drifts slowly around the city for the whole slideshow, about 20° in total.
3. **No photos:**
   - A **4 s** slow circle over the city with **"{City} · {n} nights · {k} places"**.
   - "places" counts the city's stops that have a position.
4. **The leg to the next city:**
   - **Duration:** **4–6 s**, scaled by distance: 4 s up to 200 km, 6 s at 800 km or more, linear between.
   - **Camera:** pulls back to frame the leg and follows the mode's icon along its line.
   - **Card:** **"By {train|plane|bus|ferry|car} to {City} · {km} km"**.
   - **Distance shown:** the leg's straight-line distance, rounded to 10 km.

**End:** the whole route again for 2 s, then the existing "Plan yours on Supernova" end card (film only, as today).

**Controls:**
- The day pills become **city pills**; tapping one jumps to that city's arrival.
- Play/pause works as today.

**Lengths:**
- **Playback:** the full plan. The owner's trip is about 2½ minutes.
- **Film:**
  - It runs the same plan with **3 photos a city at 2 s**, legs at **3 s**, and arrivals at **2 s**.
  - About 70–80 s for 7 cities.
  - It is never cut further: very long trips may run over the minute, as now.

## Choosing each city's photos

Pure `utils/cityPlayback.ts`, `cityPhotos(...)`.

**Sources:** only photos the viewer can already see.
- Members' place-review photos (`placeReviews`, already public on place sheets) for places on that city's days.
- For trip members, also stop-journal photos.
- Moderation-filtered, as reviews are elsewhere.

**Order:**
1. Places with the highest rating first; unrated places after rated ones.
2. Then earlier day.
3. Then stop order.

**Spread:**
- At most **one photo per place**, chosen round-robin across the city's days.
- Then a second pass, only if fewer than the limit were found.

**Limits:** 5 (playback) or 3 (film). A city with 0 photos uses the circle (above).

**Loading:**
- Photos are fetched by the existing `useStopPhotos`: only while a playback runs, then cached.
- Prints preload one city ahead, so a slow image never stalls the clock. A print that hasn't loaded in time is skipped.

## Legs: how they travelled

**Server**, pure `functions/src/legModes.ts`, wired in `legModeFunctions.ts`.

**For each leg** (city *i* → city *i + 1*):
- **Arrival day:** the trip's first day + the nights of cities 0…*i*, using the existing route rule `utils/tripRoute.ts`, mirrored on the server.
- **Candidate bookings:** bookings of the trip's members (author + `collaborators`) **linked to this trip** (`tripId`), departing on that arrival day (±0 days, using the printed local date).
- **Boarding pass:** counts if its destination airport is within **100 km** of city *i + 1*, using the airport table the server already has (`airportInfo` / `airportZones` coordinates) → `plane`.
- **Reservation with `transitMode`:**
  - `train` | `bus` | `ferry` → that mode.
  - It counts if its `placeCity` matches city *i + 1*, after the same folding and aliases as `bookingMatch`.
- **Several matches:** prefer one that matches the city, then **plane > train > ferry > bus**.
- **No match:** `null`, which the app draws as car.

**Stored** at **`trips/{tripId}/travel/legModes`** as `{ modes: (mode | null)[], updatedAtMs }`, with length = cities − 1.

- **Contents:** only the modes. No times, codes, seats, stations or owners.
- **Rules:** read for anyone who can read the trip (same check as `routes`); **no client writes**.
- **Not in `routes/`:** that collection is writable by trip editors.
- **Not on the trip doc:** every trip write re-syncs Algolia and runs the trip triggers.
- **Recomputed:**
  - from the boarding-pass and reservation triggers, when a booking linked to a trip is written or deleted, or its `tripId` changes (both old and new trip);
  - from `onTripWrittenRematch`, when a trip's cities, nights or dates change.
- **Written only when `modes` changes.**
- **Deleted with the trip:** the existing trip-deletion cleanup must remove `travel/`.
- **Backfill:** `node scripts/backfill-leg-modes.mjs [--dry-run]`, for trips with ≥ 2 cities, safe to re-run.

**App drawing:**

| Mode | Line | Icon |
|---|---|---|
| `car` (or null), `bus` | Road route via `buildPath` / route cache; viewers without a cached route get a smooth line | Car / Bus |
| `train`, `ferry` | Gentle smooth curve between the cities' points | Train / Boat |
| `plane` | High great-circle arc (existing arc) | Airplane |

- Icons are Phosphor, in the trip's route palette colour, moving along the line during the leg.
- Inside cities, no stop-to-stop routes are drawn in this mode.

## How it's built

**`utils/cityPlayback.ts`** (pure):
- `useCityPlayback(cityCount)`: true at ≥ 2;
- `cityPhotos`;
- `cityPlan(cities, legs, photos, { film })`, which gives phases with start times and durations (opening, arrive, photo×n / circle, leg, end) and the total;
- `legDurationMs(km, film)`;
- `cityCard`, `legCard`, `openingEyebrow`;
- `cityAt(planMs)`, for the pills.

**Camera:**
- Built from the phases, alongside `utils/flyoverDirector.ts` (`cameraAt`, `resumePhases`, `needsResync` reused).
- One clock for line drawing, icon position, prints and camera.

**`components/trip/TripMapView`:**
- Picks city mode vs the flyover director.
- Draws the legs by mode.
- Shows the prints and cards; reuses `FilmOverlay` for film.

**Hooks and pills:**
- `hooks/useLegModes(tripId)`: one `getDoc`, cached and persisted offline with the trip.
- City pills replace day pills in city mode.

**Server:**
- `functions/src/legModes.ts` (pure) + wiring.
- A rules block for `travel/{docId}`.
- Deletion cleanup.
- The backfill script.

## Edge cases

- **Odd city data:** a city with no positioned stops and no centre is skipped in the camera plan (its card still shows during the leg). A trip left with < 2 usable cities falls back to the flyover director.
- **Same city twice** (e.g. Prague → Vienna → Prague): each visit is its own city step, with its own photos from its own days.
- **Undated trips:** no arrival days, so every leg is car unless the travel doc says otherwise. Photos still come from each city's days.
- **Offline:** the travel doc and photos are used if cached; otherwise legs default to car and cities without cached photos use the circle.
- **Very many cities (> 12):** photos drop to 3 a city in playback too, so it stays under ~4 min.

## Testing

**Pure tests:**
- `legModes`:
  - each mode;
  - airport within / beyond 100 km;
  - wrong day;
  - unlinked booking ignored;
  - priority order;
  - city aliases;
  - length = cities − 1;
  - undated trip.
- `cityPhotos`:
  - rating order;
  - one per place;
  - round-robin across days;
  - limits 5/3;
  - moderation-filtered input;
  - zero photos.
- `cityPlan`:
  - phase order;
  - durations (playback vs film);
  - circle for photo-less cities;
  - leg duration scaling;
  - totals for the owner's trip shape.
- **The rest:**
  - card and eyebrow text;
  - the `useCityPlayback` threshold;
  - `cityAt` for the pills.

**Server check:** run the backfill `--dry-run` on the owner's trip, which should give 6 × `train`.

**Device checks:** play the owner's trip, record a video on iPhone and Android, and play a single-city trip to confirm it's unchanged.

## Release

- **Server:**
  - deploy the functions and Firestore rules, then run the backfill;
  - deploy before the app ships, so the travel doc exists. Legs read as car until then, which is harmless.
- **App:** JS only (no new native modules), so it could ship as an OTA update to 1.2.0. It would more likely ride with the next store build. Owner's call.
- **Privacy policy:** a sentence noting that a trip's playback shows how you travelled between cities (mode only), visible to whoever can see the trip.
