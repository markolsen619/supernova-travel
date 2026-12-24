# Airport transfers

**Status:** approved by the owner 2026-12-23. Ships in 1.2.4. Wording brought in line with the tested prototype the same day.

> **On hold since 2026-12-23, not in 1.2.4.** Welcome Pickups allows partner links on desktop and mobile web only, not in apps. The rules for when a ride row shows still hold; the partner, the airport table and the links need replacing with a programme that allows in-app traffic.

## Why

"How do I get from the airport?" is the first question of most trips, and the app already knows the flight. A booked ride earns a commission (Travelpayouts lists 8–9% for Welcome Pickups).

## What the traveler gets

On the day they land, by the flight: **"Book a ride from the airport · Welcome Pickups"**. It opens that city's Welcome Pickups page in the in-app browser.

## Rules

- Free. Members of the trip only, on upcoming and current trips, until the arrival day has passed.
- No server, no notifications. The link carries only the city's page name and our partner tag.
- The link works before the partner account exists; it just earns nothing.

### When it shows (`utils/airportTransfer.ts`, pure)

`transferLinks(days, cities, bookings, today, template)` returns at most one row per airport and day. For each flight on the trip, the viewer's own or shared by another member:

1. **Arrival day:** `flightClock(arrivalTime, destination).date`. An arrival at or before the departure can't be right (an overnight flight typed with one date) and counts as none. Without an arrival time, the booking's printed `localDate`, else the departure day. The row goes on that trip day; an overnight flight's row is therefore on the day after the flight itself. An arrival day that isn't on the trip, or is before today, gives no row.
2. **Not a connection:** skip it if another flight on the trip leaves the same airport within 8 hours of the arrival (or, without an arrival time, within 24 hours of this flight's departure). A longer stop usually means a night in the city, where a ride is useful.
3. **Not the flight home:** the airport must be within 100 km of one of the trip's cities. Cities without a position are ignored; if none has one, there are no rows. Landing back at JFK never offers a ride in New York.
4. **Served:** the airport is in the table below.
5. **No rental car:** skip it if a `rental_car` reservation starts on the arrival day.
6. A cancelled flight never counts, and neither does a cancelled rental car. For the viewer's own bookings that includes one an email cancelled (`cancelledByImport`). Another member's shared copy doesn't carry that field, so their flight can still show a row; fixing it needs a server change and is left out.

An AI itinerary often has a stop like "Airport to hotel". That doesn't hide the row; it is the moment the link is useful.

### Which airports (`data/transferCities.ts`, generated)

Maps an airport code to Welcome Pickups' page name and the airport's position: `KIX → osaka`. Built by `scripts/build-transfer-cities.mjs` from a checked-in copy of the site's own city list (374 cities, read 2026-12-23) and the airport list the app already uses.

- **Automatic:** the airport's own city if it is listed, else the nearest listed city in the same country within 40 km. This matched 615 airports, small ones included; with the ones by hand the table has 671. (Nearest alone gave Dubai's airport to Sharjah.) A looser 80 km limit added 392 more, but many belong to another place: Cozumel to Cancún, Victoria to Vancouver, Providence to Boston.
- **By hand, airports further out that are still the city's own:** Tokyo `NRT`, Seoul `ICN`, Kuala Lumpur `KUL`, Milan `MXP` `BGY`, Paris `BVA`, London `LGW` `STN` `LTN`, Brussels `CRL`, Arusha `JRO`. Each one's city page is opened while building, and an airport it doesn't seem to cover is dropped (Beijing `PKX` was: the page says only "Beijing Airport").
- **By hand, 38 places the name match can't find**, mostly islands: Santorini `JTR`, Skiathos `JSI`, Crete `HER` `CHQ`, Mykonos `JMK`, Zakynthos `ZTH`, Paros `PAS`, Naxos `JNX`, Samos `SMI`, Kefalonia `EFL`, Lesvos `MJT`, Aktion `PVK`, Figari `FSC`, Saint Martin `SXM` `SFG`, Mallorca `PMI`, Gran Canaria `LPA`, Lanzarote `ACE`, Cyprus `LCA` `PFO`, Madeira `FNC`, Cappadocia `NAV` `ASR`, Huatulco `HUX`, Bali `DPS`, Lombok `LOP`, Billund `BLL`, Malta `MLA`, Marsa Alam `RMF`, Queenstown `ZQN`, Antigua `ANU`, Mauritius `MRU`, Aruba `AUA`, Boracay `MPH` `KLO`, Tivat `TIV`, Curaçao `CUR`, Bahrain `BAH`, Saint Lucia `UVF` `SLU`, Tahiti `PPT`, Guadeloupe `PTP`, Barbados `BGI`, Martinique `FDF`. Basel's `BSL` gets the same page as `MLH`.
- **Left out although within 40 km:**
  - `OAK` (San Francisco), `FLL` (Miami), `BUR` and `LGB` (Los Angeles): the San Francisco page doesn't mention Oakland, and the other two pages weren't checked.
  - `BWK` `ISJ` `JKL` `MNF` `NCA` `PIC` `PTF` `RTS` `WIK`: across the water from the city.
  - `ANR` `BOH` `MZL` `POT`: another city's airport.
- The script prints every match between 25 and 40 km for a read-through before the table is committed.

Listed means the city has a page. It isn't proof that every airport near it is covered; the page itself says so when a ride isn't available.

### The link

`https://www.welcomepickups.com/{slug}/`, confirmed by opening New York, Osaka, Boracay and San Francisco. Not `/{slug}/airport-transfer/`, which was only seen for Rome.

`linkTemplatesFromEnv` gains `welcomePickups` from `EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE`, applied with `applyTemplate` like the train links.

**Fix that comes with it:** partner templates never reach store builds today. Expo's production compile fills in only direct `process.env.EXPO_PUBLIC_X` reads, and both callers pass the whole `process.env`, so the Airalo, Trip.com and 12Go tags are missing from every store build (confirmed on a production bundle, 2026-12-23). `utils/partnerLinks.ts` exports `PARTNER_TEMPLATES`, which reads each one by name, and every caller uses that.

### The row

In DayTimeline's booked block, right after the flight when both are on the same day, otherwise at the top of the block (`transferPlace` decides). A day with no bookings of its own still shows the block for it. Styled like the "Find trains & buses" link: 44pt, `Taxi` icon in the transport colour from `ACTIVITY_ICONS`, light haptic, link role for screen readers. It isn't repeated under "Getting here".

## Privacy policy

`hosting/privacy.html`, "Booking links", names each partner: add Welcome Pickups. Deployed with OpenTable's, on the owner's OK.

## Tests

- `transferLinks`: same-day and overnight arrivals, no arrival time, a connection, the flight home, two members on one flight, a rental car, a cancelled flight, an unserved airport, a past day, a multi-city trip.
- The table: the airports above, the ones left out, Cozumel and Victoria absent, and no duplicate codes.
- `linkTemplatesFromEnv` with the new template set, blank and missing; the file compiled as a store build does it still carries every template; no code passes the whole `process.env`.

## Owner's part

Join Welcome Pickups in Travelpayouts and put its link template in EAS before the final 1.2.4 build. Without it, the links work and earn nothing until the next build.

## Left out

Rides to the airport; train and ferry arrivals; asking "Did you book?" afterwards; other transfer companies; showing it on Home.
