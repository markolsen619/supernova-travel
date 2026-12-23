# Reserve a table

**Status:** design approved in conversation by the owner 2026-12-23; spec awaiting the owner's review. Ships in 1.2.4.

## Why

A restaurant stop's button says "Reserve or call" and opens Google Maps, which leaves the traveler to find the booking page. In the US and Canada, OpenTable's search gets them there directly.

## What the traveler gets

Opening a restaurant stop in the US or Canada shows **"Reserve a table · OpenTable"**. It opens OpenTable's search for that restaurant and city in the in-app browser. Everywhere else the button stays "Reserve or call" with Google Maps.

## Rules

- Free, no server. The link carries only the restaurant's name, its city and, if we ever have one, our partner tag.
- **Where:** `reservePartner(countryCode)` in `utils/restaurantBooking.ts` returns `'opentable'` for `US` and `CA`, otherwise null.
- **Which country:** the place's own `countryCode`, else the country of the stop's day's city. The place sheet's `booking` gains `countryCode` for this. With neither, Google Maps.
- **Which places:** the button changes only for restaurant stops, inside `buildBookingAction`. Places that don't take reservations keep Google Maps: `buildBookingAction` gets the place's `primaryType`, and a small set (`cafe`, `coffee_shop`, `bakery`, `fast_food_restaurant`, `ice_cream_shop`, `sandwich_shop`, `bar`, `pub`) is excluded. An unknown type counts as a restaurant.
- **The link:** `https://www.opentable.com/s?term={name, city}`, with the text from the existing `bookingSearchText`. Checked 2026-12-23: Zuni Cafe (San Francisco), Girl & the Goat (Chicago), Miku (Vancouver) and Alo (Toronto) were found. Canada uses `opentable.com` too; `opentable.ca` stayed blank.
- **Partner tag:** `linkTemplatesFromEnv` gains `openTable` from `EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE`, optional. No commission is assumed; we found no published rates.
- **If the restaurant isn't on OpenTable,** its search shows others, and the traveler still needs a way to call. So under the button, a plain text link **"Not on OpenTable? Call or see it on Google Maps"** opens the page "Reserve or call" opens today. `buildBookingAction` returns it as an optional `fallback: { label, url }`, set only with OpenTable. The sheet is a fixed panel, so the link's 44pt is checked on a small phone in both themes; if it doesn't fit, the address line gives way first.

The button's look doesn't change; its label and link do, and the text link is new. The globe, opened with no trip, is unchanged.

## Privacy policy

`hosting/privacy.html`, "Booking links": add OpenTable. Deployed with Welcome Pickups', on the owner's OK.

## Tests

- `buildBookingAction`: the fallback link present with OpenTable and absent otherwise; a restaurant in the US, Canada, France and with no country; the city's country as fallback; the place's country winning over the city's; a cafe in the US; hotels and sights unchanged.
- The link for names with `&`, accents and commas, with and without a template.

## Left out

- **TheFork.** Its site refused our browser, so its links couldn't be checked.
- A "Reserve" link on the itinerary row, and asking "Did you book?" afterwards.
- Date, time and party size in the link.
