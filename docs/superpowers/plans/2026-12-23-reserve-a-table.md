# Reserve a Table Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a restaurant stop in the US or Canada, the place sheet's button becomes "Reserve a table · OpenTable", with Google Maps one tap below it.

**Architecture:** No server. The place sheet already builds its button with `buildBookingAction`; this adds one more outcome.
- **`utils/restaurantBooking.ts`:** which countries OpenTable serves, which places take reservations, and the search link.
- **`utils/bookingLinks.ts`:** `buildBookingAction` picks OpenTable for such a restaurant, and returns a `fallback` link to Google Maps.
- **`PlaceDetailSheet` and the trip page:** show the second link, and pass the day's city's country, since itinerary stops don't store one.

**Tech Stack:** TypeScript, React Native (Expo 54), Jest (pure tests). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-reserve-a-table-design.md`

## Global Constraints

- US and Canada only. Free, no server. Elsewhere "Reserve or call" with Google Maps stays exactly as it is; so does the globe.
- Link: `https://www.opentable.com/s?term={name, city}`, `.com` for Canada too, text from `bookingSearchText`. It carries only the restaurant's name, its city, and a partner tag if we ever have one (`EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE`). Assume no commission.
- Country: the place's own, else the country of the city that stop's day is in. With neither, Google Maps.
- Only restaurant stops. Not for `cafe`, `coffee_shop`, `bakery`, `fast_food_restaurant`, `ice_cream_shop`, `sandwich_shop`, `bar`, `pub`. A type we don't know counts as a restaurant.
- Button: "Reserve a table · OpenTable". Second link: "Not on OpenTable? Call or see it on Google Maps", at least 44pt tall, shown only with OpenTable. The button's look doesn't change.
- `@/` imports; colours through `useTheme()`; no emoji.

**Order:** runs last, after `2026-12-23-golden-hour-jet-lag.md` and `2026-12-23-airport-transfers.md`. It uses `PARTNER_TEMPLATES` from the second.

## Review Focus

1. **A restaurant that isn't on OpenTable.** The traveler must still have a way to call it. Pinned in Task 2 (the OpenTable tests check `fallback`).
2. **A stop typed by hand, never matched to a place.** Both links still work, by name. Pinned in Task 2 (`a stop typed by hand, with no place id, still gets both links by name`).
3. **A coffee shop or bakery saved as a restaurant stop.** No "Reserve a table" where nobody reserves. Pinned in Task 1 (`leaves out the places people walk into`).
4. **A city trip that crosses the border** (Seattle, then Vancouver, then Tokyo). Each stop goes by its own day's city. Pinned in Task 2 (the `bookingCountry` tests); the trip page's lookup is checked by eye in Task 4.
5. **An unknown country.** Google Maps, not a guess. Pinned in Task 1 (`is nobody elsewhere or when the country is unknown`).

Known and not tested: the button can change a moment after the sheet opens, once the place's type has loaded; and a vague title ("Dinner: tacos") on a stop that has a position but no matched name gives a vague search.

---

### Task 1: Where OpenTable works

**Files:**
- Create: `utils/restaurantBooking.ts`
- Modify: `utils/partnerLinks.ts`, `.env.local.example`, `CLAUDE.md` (Environment table)
- Test: `__tests__/utils/restaurantBooking.test.ts` (new), `__tests__/utils/partnerTemplates.test.ts`, `__tests__/utils/esim.test.ts`, `__tests__/utils/trainLinks.test.ts`

**Interfaces:**
- Consumes: `LinkTemplates`, `PARTNER_TEMPLATES` and `linkTemplatesFromEnv` in `utils/partnerLinks.ts`, as the airport transfers plan left them.
- Produces: `reservePartner(countryCode): 'opentable' | null`; `takesReservations(primaryType): boolean`; `openTableUrl(searchText: string, template: string | null): string`; `PARTNER_TEMPLATES.openTable`.

- [ ] **Step 1: Write the failing test**

`__tests__/utils/restaurantBooking.test.ts`:

```ts
import { openTableUrl, reservePartner, takesReservations } from '@/utils/restaurantBooking';

describe('reservePartner', () => {
  it('is OpenTable in the US and Canada, however the code is written', () => {
    expect(['US', 'CA', 'us'].map(reservePartner)).toEqual(['opentable', 'opentable', 'opentable']);
  });

  it('is nobody elsewhere or when the country is unknown', () => {
    expect(['FR', 'MX', '', null, undefined].map(reservePartner)).toEqual([null, null, null, null, null]);
  });
});

describe('takesReservations', () => {
  it('leaves out the places people walk into', () => {
    const walkIn = ['cafe', 'coffee_shop', 'bakery', 'fast_food_restaurant', 'ice_cream_shop', 'sandwich_shop', 'bar', 'pub'];
    expect(walkIn.filter(takesReservations)).toEqual([]);
  });

  it('counts restaurants, and a place whose type is not known yet', () => {
    expect(['restaurant', 'italian_restaurant', null, undefined].map(takesReservations)).toEqual([true, true, true, true]);
  });
});

describe('openTableUrl', () => {
  const term = (url: string) => new URL(url).searchParams.get('term');

  it('searches OpenTable for the text', () => {
    const url = openTableUrl('Zuni Cafe, San Francisco', null);
    expect(url).toMatch(/^https:\/\/www\.opentable\.com\/s\?term=/);
    expect(term(url)).toBe('Zuni Cafe, San Francisco');
  });

  it.each(['Girl & the Goat', 'Café Boulud', 'Smith, Jones + Co. #1', '100% Kitchen'])('keeps %s whole', (name) => {
    const url = openTableUrl(name, null);
    expect(url).not.toContain(' ');
    expect(term(url)).toBe(name);
  });

  it('goes through the partner template when there is one', () => {
    const url = openTableUrl('Girl & the Goat, Chicago', 'https://tp.test/r?u={url}');
    const target = new URL(url).searchParams.get('u')!;
    expect(url).toMatch(/^https:\/\/tp\.test\//);
    expect(term(target)).toBe('Girl & the Goat, Chicago');
  });
});
```

`__tests__/utils/partnerTemplates.test.ts`:

```diff
@@ -3,7 +3,7 @@ import { join } from 'path';
 import { transformSync } from '@babel/core';
 import { linkTemplatesFromEnv } from '@/utils/partnerLinks';
 
-const NAMES = ['EXPO_PUBLIC_AIRALO_LINK_TEMPLATE', 'EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE', 'EXPO_PUBLIC_12GO_LINK_TEMPLATE', 'EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE'];
+const NAMES = ['EXPO_PUBLIC_AIRALO_LINK_TEMPLATE', 'EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE', 'EXPO_PUBLIC_12GO_LINK_TEMPLATE', 'EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE', 'EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE'];
 
 /** A store build has no `process.env`: Expo writes in only the values read by name. This compiles the file as a store build does. */
 function storeBuild(file: string): string {
```

`__tests__/utils/esim.test.ts`:

```diff
@@ -1,7 +1,7 @@
 import { applyTemplate, linkTemplatesFromEnv } from '@/utils/partnerLinks';
 import { airaloUrl, esimHomeLine } from '@/utils/esim';
 
-const none = { airalo: null, tripcom: null, twelveGo: null, welcomePickups: null };
+const none = { airalo: null, tripcom: null, twelveGo: null, welcomePickups: null, openTable: null };
 const trip = (codes: string[], startDay: string | null) => ({
   id: 't1', destination: { countryCode: codes[0] }, additionalDestinations: codes.slice(1).map((c) => ({ countryCode: c })), startDay, startDate: null, endDate: null,
 }) as never;
```

`__tests__/utils/trainLinks.test.ts`:

```diff
@@ -3,7 +3,7 @@ import { applyTemplate, linkTemplatesFromEnv } from '@/utils/partnerLinks';
 
 // Owner 2026-11-12: Omio isn't on Travelpayouts for this account, impact.com declined us and Trainline isn't listed, so
 // trains go to Trip.com in Europe and 12Go in Asia (Travelpayouts), chosen by country like tours (GetYourGuide/Viator).
-const none = { airalo: null, tripcom: null, twelveGo: null, welcomePickups: null };
+const none = { airalo: null, tripcom: null, twelveGo: null, welcomePickups: null, openTable: null };
 const prague = { name: 'Prague', countryCode: 'CZ', lat: 50.0755, lng: 14.4378 };
 const budapest = { name: 'Budapest', countryCode: 'HU', lat: 47.4979, lng: 19.0402 };
 const bangkok = { name: 'Bangkok', countryCode: 'TH', lat: 13.7563, lng: 100.5018 };
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx jest __tests__/utils/restaurantBooking.test.ts __tests__/utils/partnerTemplates.test.ts __tests__/utils/esim.test.ts __tests__/utils/trainLinks.test.ts --watchAll=false`

Expected: the `restaurantBooking` suite fails to run ("Cannot find module '@/utils/restaurantBooking'"), and 1 failed, 19 passed in the others.

- [ ] **Step 3: Write the module and add the template**

`utils/restaurantBooking.ts`:

```ts
/**
 * Reserving a table (spec 2026-12-23): OpenTable's search in the US and Canada. The link carries only the restaurant's
 * name and city. Elsewhere there's no partner, and the button stays on Google Maps. Pure.
 */
import { applyTemplate } from '@/utils/partnerLinks';

const OPENTABLE_COUNTRIES = new Set(['US', 'CA']);

export const reservePartner = (countryCode: string | null | undefined): 'opentable' | null =>
  countryCode && OPENTABLE_COUNTRIES.has(countryCode.toUpperCase()) ? 'opentable' : null;

/** Google place types people walk into. */
const WALK_IN = new Set(['cafe', 'coffee_shop', 'bakery', 'fast_food_restaurant', 'ice_cream_shop', 'sandwich_shop', 'bar', 'pub']);

/** A type we don't know yet counts as a restaurant. */
export const takesReservations = (primaryType: string | null | undefined) => !primaryType || !WALK_IN.has(primaryType);

/** opentable.com covers Canada too (opentable.ca stayed blank, 2026-12-23). */
export const openTableUrl = (searchText: string, template: string | null) =>
  applyTemplate(`https://www.opentable.com/s?${new URLSearchParams({ term: searchText }).toString()}`, template);
```

`utils/partnerLinks.ts`:

```diff
@@ -1,10 +1,10 @@
 /**
- * Affiliate tagging for Airalo, Trip.com, 12Go (spec 2026-11-12) and Welcome Pickups (2026-12-23) as build-setting
- * templates, so signing up needs no code: `{url}` = the target URL-encoded (a network's redirect wrapper, e.g.
+ * Affiliate tagging for Airalo, Trip.com, 12Go (spec 2026-11-12), Welcome Pickups and OpenTable (2026-12-23) as
+ * build-setting templates, so signing up needs no code: `{url}` = the target URL-encoded (a network's redirect wrapper, e.g.
  * Travelpayouts' tp.media), `{raw}` = the target as is (append parameters). No template → the plain link (works, earns
  * nothing). Pure.
  */
-export type LinkTemplates = Record<'airalo' | 'tripcom' | 'twelveGo' | 'welcomePickups', string | null>;
+export type LinkTemplates = Record<'airalo' | 'tripcom' | 'twelveGo' | 'welcomePickups' | 'openTable', string | null>;
 
 export function linkTemplatesFromEnv(env: Record<string, string | undefined>): LinkTemplates {
   const v = (k: string) => (env[k] && env[k]!.trim() ? env[k]!.trim() : null);
@@ -13,6 +13,7 @@ export function linkTemplatesFromEnv(env: Record<string, string | undefined>): L
     tripcom: v('EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE'),
     twelveGo: v('EXPO_PUBLIC_12GO_LINK_TEMPLATE'),
     welcomePickups: v('EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE'),
+    openTable: v('EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE'),
   };
 }
 
@@ -22,6 +23,7 @@ export const PARTNER_TEMPLATES = linkTemplatesFromEnv({
   EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE: process.env.EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE,
   EXPO_PUBLIC_12GO_LINK_TEMPLATE: process.env.EXPO_PUBLIC_12GO_LINK_TEMPLATE,
   EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE: process.env.EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE,
+  EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE: process.env.EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE,
 });
 
 export function applyTemplate(url: string, template: string | null): string {
```

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx jest __tests__/utils/restaurantBooking.test.ts __tests__/utils/partnerTemplates.test.ts __tests__/utils/esim.test.ts __tests__/utils/trainLinks.test.ts --watchAll=false`

Expected: 30 passed, 4 suites.

- [ ] **Step 5: Document the variable**

In `.env.local.example`, after `EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE=`:

```text
EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE=
```

In `CLAUDE.md`'s Environment table, in the same row as the other templates: add `` / `EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE` `` to the first cell, and add "(OpenTable's stays unset until we have a partner account)" after "(all via Travelpayouts)".

- [ ] **Step 6: Commit**

```bash
git add utils/restaurantBooking.ts utils/partnerLinks.ts .env.local.example CLAUDE.md __tests__/utils/restaurantBooking.test.ts __tests__/utils/partnerTemplates.test.ts __tests__/utils/esim.test.ts __tests__/utils/trainLinks.test.ts
git commit -m "feat(places): where OpenTable works, and its link

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 2: The button's rule

**Files:**
- Modify: `utils/bookingLinks.ts`
- Test: `__tests__/utils/bookingLinks.test.ts`

**Interfaces:**
- Consumes: `reservePartner`, `takesReservations`, `openTableUrl` (Task 1).
- Produces: `BookingAction.fallback?: { label: string; url: string }`; `BookingActionInput` gains `primaryType?` and `openTableTemplate?`; `bookingCountry(type, place, city)`, which uses the city's country only for restaurants.

- [ ] **Step 1: Write the failing test**

`__tests__/utils/bookingLinks.test.ts`:

```diff
@@ -1,4 +1,4 @@
-import { buildBookingAction, bookingSearchText } from '@/utils/bookingLinks';
+import { bookingCountry, bookingSearchText, buildBookingAction } from '@/utils/bookingLinks';
 
 const hotel = {
   type: 'hotel' as const,
@@ -95,6 +95,80 @@ describe('buildBookingAction — restaurants and activities', () => {
   });
 });
 
+describe('buildBookingAction — a table in the US and Canada', () => {
+  const zuni = {
+    type: 'restaurant' as const, placeId: 'ChIJzuni', name: 'Zuni Cafe', near: 'San Francisco', countryCode: 'US',
+    checkIn: null, checkOut: null, affiliateId: null,
+  };
+
+  it('offers a table on OpenTable, with Google Maps kept as the way to call', () => {
+    expect(buildBookingAction(zuni)).toEqual({
+      label: 'Reserve a table · OpenTable',
+      url: 'https://www.opentable.com/s?term=Zuni+Cafe%2C+San+Francisco',
+      fallback: {
+        label: 'Not on OpenTable? Call or see it on Google Maps',
+        url: 'https://www.google.com/maps/search/?api=1&query=Zuni%20Cafe&query_place_id=ChIJzuni',
+      },
+    });
+  });
+
+  it('works the same in Canada', () => {
+    expect(buildBookingAction({ ...zuni, name: 'Alo', near: 'Toronto', countryCode: 'CA' })!.url).toContain('opentable.com');
+  });
+
+  it.each([['France', 'FR'], ['an unknown country', null]])('stays on Google Maps in %s, with no second link', (_, countryCode) => {
+    const action = buildBookingAction({ ...zuni, countryCode })!;
+    expect(action.label).toBe('Reserve or call');
+    expect(action.url).toContain('google.com/maps');
+    expect(action.fallback).toBeUndefined();
+  });
+
+  it('stays on Google Maps for a cafe, which takes no reservations', () => {
+    expect(buildBookingAction({ ...zuni, primaryType: 'cafe' })!.label).toBe('Reserve or call');
+  });
+
+  it('stays on Google Maps when the place has no name to search for', () => {
+    expect(buildBookingAction({ ...zuni, name: ' ' })!.url).toContain('google.com/maps');
+  });
+
+  it('a stop typed by hand, with no place id, still gets both links by name', () => {
+    const action = buildBookingAction({ ...zuni, placeId: '' })!;
+    expect(action.label).toBe('Reserve a table · OpenTable');
+    expect(action.fallback!.url).toMatch(/google\.com\/maps\/search\/\?api=1&query=Zuni%20Cafe/);
+    expect(action.fallback!.url).not.toContain('query_place_id');
+  });
+
+  it('carries the partner tag when there is one', () => {
+    expect(buildBookingAction({ ...zuni, openTableTemplate: 'https://tp.test/r?u={url}' })!.url).toMatch(/^https:\/\/tp\.test\//);
+  });
+
+  it('leaves hotels and sights with one link', () => {
+    const partnerIds = { gygPartnerId: null, viatorPid: null, viatorMcid: null };
+    const sight = buildBookingAction({ ...zuni, type: 'activity', partnerIds })!;
+    expect([buildBookingAction({ ...hotel, countryCode: 'US' })!.fallback, sight.fallback]).toEqual([undefined, undefined]);
+    expect(sight.label).toContain('Viator');
+  });
+});
+
+describe('bookingCountry', () => {
+  it('uses the place’s own country first, for a stop across the border from its city', () => {
+    expect(bookingCountry('restaurant', 'CA', 'US')).toBe('CA');
+  });
+
+  it('uses the city’s country for a restaurant saved without one', () => {
+    expect(bookingCountry('restaurant', null, 'US')).toBe('US');
+    expect(bookingCountry('restaurant', '', 'US')).toBe('US');
+  });
+
+  it('leaves other stops as they were: only the place’s own', () => {
+    expect(bookingCountry('activity', null, 'US')).toBeNull();
+  });
+
+  it('is unknown when neither has one', () => {
+    expect(bookingCountry('restaurant', null, null)).toBeNull();
+  });
+});
+
 describe('buildBookingAction — nothing to book', () => {
   it('returns null for free time', () => {
     expect(
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx jest __tests__/utils/bookingLinks.test.ts --watchAll=false`

Expected: 8 failed (4 on OpenTable, 4 with "bookingCountry is not a function"), 21 passed.

- [ ] **Step 3: Add OpenTable and the fallback**

`utils/bookingLinks.ts`:

```diff
@@ -1,5 +1,6 @@
 import type { ActivityType } from '@/types';
 import { activityPartner, activityPartnerUrl, PARTNER_NAME, type PartnerIds } from '@/utils/activityBooking';
+import { openTableUrl, reservePartner, takesReservations } from '@/utils/restaurantBooking';
 
 /**
  * Where a "book this" button sends someone.
@@ -10,12 +11,16 @@ import { activityPartner, activityPartnerUrl, PARTNER_NAME, type PartnerIds } fr
  * permits, because travel is a real-world service rather than digital
  * content, so it is outside In-App Purchase.
  *
- * Two destinations, chosen by what the stop is:
+ * Where it goes depends on what the stop is:
  *
  *  - Hotels go to Booking.com with the trip's own dates prefilled. This is
  *    the affiliate relationship and the only one worth the integration —
  *    hotels are the highest-value line in an itinerary.
  *
+ *  - Sights go to a tours partner (utils/activityBooking), and restaurants in
+ *    the US and Canada to OpenTable (utils/restaurantBooking), with the Google
+ *    Maps entry kept as a second link for a place OpenTable doesn't have.
+ *
  *  - Everything else bookable goes to its Google Maps entry, which already
  *    carries the place's own reserve / call / website actions. That is
  *    deliberate rather than lazy: fetching a website or phone number
@@ -27,6 +32,8 @@ export interface BookingAction {
   /** Names the destination, so it is obvious this leaves the app. */
   label: string;
   url: string;
+  /** A second, quieter link for when the first may not have the place. */
+  fallback?: { label: string; url: string };
 }
 
 export interface BookingActionInput {
@@ -43,10 +50,14 @@ export interface BookingActionInput {
   checkOut: string | null;
   /** EXPO_PUBLIC_BOOKING_AFFILIATE_ID. Absent until the account exists. */
   affiliateId: string | null;
-  /** The place's country, for the tours partner (Viator in North America, else GetYourGuide). */
+  /** The place's country (`bookingCountry`), which picks the tours partner and whether OpenTable covers it. */
   countryCode?: string | null;
   /** Tours partners' affiliate ids (utils/activityBooking). Without them activities still link, earning nothing. */
   partnerIds?: PartnerIds | null;
+  /** Google's own type for the place, once loaded: a cafe takes no reservations. */
+  primaryType?: string | null;
+  /** EXPO_PUBLIC_OPENTABLE_LINK_TEMPLATE (utils/partnerLinks). */
+  openTableTemplate?: string | null;
 }
 
 /** Types with nothing to book: free time, and a flight already ticketed. */
@@ -86,6 +97,13 @@ function bookingComUrl(input: BookingActionInput): string {
   return `https://www.booking.com/searchresults.html?${params.toString()}`;
 }
 
+/**
+ * A stop saved on an itinerary has no country of its own, so a restaurant takes its city's. Other stops don't: their
+ * tours partner has always gone by the place's own country alone.
+ */
+export const bookingCountry = (type: ActivityType | null, place: string | null | undefined, city: string | null | undefined) =>
+  place || (type === 'restaurant' ? city : null) || null;
+
 export function buildBookingAction(input: BookingActionInput): BookingAction | null {
   if (!input.placeId && !input.name.trim()) return null;
   if (input.type && NOT_BOOKABLE.has(input.type)) return null;
@@ -100,8 +118,14 @@ export function buildBookingAction(input: BookingActionInput): BookingAction | n
     return { label: `Find tickets & tours · ${PARTNER_NAME[partner]}`, url: activityPartnerUrl({ name: input.name, near: input.near ?? null, countryCode: input.countryCode ?? null }, input.partnerIds) };
   }
 
-  return {
-    label: input.type === 'restaurant' ? 'Reserve or call' : 'Tickets and hours',
-    url: googleMapsUrl(input.placeId, input.name),
-  };
+  const mapsUrl = googleMapsUrl(input.placeId, input.name);
+  if (input.type === 'restaurant' && input.name.trim() && reservePartner(input.countryCode) && takesReservations(input.primaryType)) {
+    return {
+      label: 'Reserve a table · OpenTable',
+      url: openTableUrl(bookingSearchText(input.name, input.near ?? null), input.openTableTemplate ?? null),
+      fallback: { label: 'Not on OpenTable? Call or see it on Google Maps', url: mapsUrl },
+    };
+  }
+
+  return { label: input.type === 'restaurant' ? 'Reserve or call' : 'Tickets and hours', url: mapsUrl };
 }
```

- [ ] **Step 4: Run it to make sure it passes**

Run: `npx jest __tests__/utils/bookingLinks.test.ts --watchAll=false`

Expected: 29 passed.

- [ ] **Step 5: Commit**

```bash
git add utils/bookingLinks.ts __tests__/utils/bookingLinks.test.ts
git commit -m "feat(places): restaurants in the US and Canada book through OpenTable

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 3: The sheet and the trip page

**Files:**
- Modify: `components/search/PlaceDetailSheet.tsx`, `app/trip/[id].tsx` (`placeBooking`, ~line 756)

**Interfaces:**
- Consumes: `bookingCountry`, `BookingAction.fallback` (Task 2); `PARTNER_TEMPLATES.openTable` (Task 1).
- Produces: the sheet's `booking` prop gains `countryCode?: string | null`. The trip page is the only screen that passes `booking`.

This project has no component tests, so this task is checked by the type checker here and by eye in Task 4.

- [ ] **Step 1: Show the second link and pass the country**

`components/search/PlaceDetailSheet.tsx`:

```diff
@@ -19,7 +19,8 @@ import type { ThemeColors } from '@/constants/colors';
 import { usePlacesStore, type EnrichedPlace } from '@/stores/usePlacesStore';
 import type { ActivityType } from '@/types';
 import { PlaceReviewsSummary } from '@/components/places/PlaceReviewsSummary';
-import { buildBookingAction } from '@/utils/bookingLinks';
+import { bookingCountry, buildBookingAction, type BookingAction } from '@/utils/bookingLinks';
+import { PARTNER_TEMPLATES } from '@/utils/partnerLinks';
 import { activityPartner, activityPartnerUrl, isSightType, partnerIdsFromEnv, PARTNER_NAME } from '@/utils/activityBooking';
 import * as WebBrowser from 'expo-web-browser';
 import { enrichPlaceById } from '@/services/places/googlePlaces';
@@ -49,8 +50,8 @@ interface Props {
   addToTripLabel?: string;
   /**
    * What kind of stop this is, and the trip's dates, when the sheet was
-   * opened from an itinerary. Drives the booking hand-off: hotels go to
-   * Booking.com with those dates prefilled, everything else to Maps.
+   * opened from an itinerary. Drives the booking hand-off
+   * (utils/bookingLinks): hotels go to Booking.com with those dates prefilled.
    * Omitted on the globe, where a tapped place belongs to no trip yet and
    * there are no dates to carry.
    */
@@ -60,6 +61,8 @@ interface Props {
     checkOut: string | null;
     /** The city the stop is in, to narrow the Booking.com search. */
     near?: string | null;
+    /** That city's country, for a restaurant saved without its own. */
+    countryCode?: string | null;
   };
   /**
    * Override the resolved theme palette — search.tsx renders this sheet over
@@ -211,13 +214,13 @@ export function PlaceDetailSheet({
   );
 
   // Booking hand-off. From a trip stop: by the stop's type (hotels → Booking.com, sights → tours partner,
-  // the rest → Maps). On the globe, with no trip: only sights, as tickets and tours (owner, 2026-11-01).
+  // US and Canadian restaurants → OpenTable, the rest → Maps). On the globe, with no trip: only sights, as tickets and tours (owner, 2026-11-01).
   const partnerIds = partnerIdsFromEnv({
     EXPO_PUBLIC_GYG_PARTNER_ID: process.env.EXPO_PUBLIC_GYG_PARTNER_ID,
     EXPO_PUBLIC_VIATOR_PID: process.env.EXPO_PUBLIC_VIATOR_PID,
     EXPO_PUBLIC_VIATOR_MCID: process.env.EXPO_PUBLIC_VIATOR_MCID,
   });
-  const bookingAction = useMemo(() => (booking
+  const bookingAction = useMemo((): BookingAction | null => (booking
     ? buildBookingAction({
         type: booking.type,
         placeId: displayPlace.placeId,
@@ -226,8 +229,10 @@ export function PlaceDetailSheet({
         checkIn: booking.checkIn,
         checkOut: booking.checkOut,
         affiliateId: process.env.EXPO_PUBLIC_BOOKING_AFFILIATE_ID ?? null,
-        countryCode: displayPlace.countryCode ?? null,
+        countryCode: bookingCountry(booking.type, displayPlace.countryCode, booking.countryCode),
         partnerIds,
+        primaryType: displayPlace.primaryType,
+        openTableTemplate: PARTNER_TEMPLATES.openTable,
       })
     : isSightType(displayPlace.primaryType)
       ? {
@@ -247,6 +252,12 @@ export function PlaceDetailSheet({
     WebBrowser.openBrowserAsync(bookingAction.url);
   }, [bookingAction]);
 
+  const handleFallback = useCallback(() => {
+    if (!bookingAction?.fallback) return;
+    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
+    WebBrowser.openBrowserAsync(bookingAction.fallback.url);
+  }, [bookingAction]);
+
   const typeLabel = humanizeType(displayPlace.primaryType);
   const fromTrip = !!booking;
   const hoursLine = todaysHoursLine(displayPlace.openingHours);
@@ -393,6 +404,11 @@ export function PlaceDetailSheet({
           <ArrowRight size={16} color="rgba(255,255,255,0.7)" weight="bold" />
         </TouchableOpacity>
       ) : null}
+      {bookingAction?.fallback ? (
+        <TouchableOpacity style={styles.fallbackLink} onPress={handleFallback} activeOpacity={0.7} accessibilityRole="link">
+          <Text style={[styles.fallbackText, { color: colors.text.secondary }]}>{bookingAction.fallback.label}</Text>
+        </TouchableOpacity>
+      ) : null}
 
       {/* Open in Maps (owner, 2026-11-08). */}
       {displayPlace.lat != null && displayPlace.lng != null ? (
@@ -561,6 +577,8 @@ const styles = StyleSheet.create({
     paddingHorizontal: Spacing['5'],
     marginTop: Spacing['1'],
   },
+  fallbackLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
+  fallbackText: { fontSize: FontSize.sm },
   planBtnText: {
     flex: 1,
     fontSize: FontSize.base,
```

`app/trip/[id].tsx`:

```diff
@@ -757,7 +757,7 @@ export default function TripDetailScreen() {
   const placeBooking = useMemo(() => {
     if (!trip || !placeActivity) return null;
     const dayIndex = trip.days.findIndex((d) => d.activities.some((a) => a.id === placeActivity.id));
-    const near = destinationAt(trip, dayIndex >= 0 ? (dayDestinationIndices[dayIndex] ?? 0) : 0).name;
+    const city = destinationAt(trip, dayIndex >= 0 ? (dayDestinationIndices[dayIndex] ?? 0) : 0);
     const tripStart = trip.startDate ? trip.startDate.toDate() : null;
     const tripEnd = trip.endDate ? trip.endDate.toDate() : null;
     const stay = placeActivity.type === 'hotel'
@@ -769,7 +769,8 @@ export default function TripDetailScreen() {
       : { checkIn: tripStart, checkOut: tripEnd };
     return {
       type: placeActivity.type,
-      near,
+      near: city.name,
+      countryCode: city.countryCode,
       checkIn: stay.checkIn ? toCalendarDate(stay.checkIn) : null,
       checkOut: stay.checkOut ? toCalendarDate(stay.checkOut) : null,
     };
```

- [ ] **Step 2: Check types**

Run: `npx tsc --noEmit`

Expected: no errors.

- [ ] **Step 3: Commit**

```bash
git add components/search/PlaceDetailSheet.tsx 'app/trip/[id].tsx'
git commit -m "feat(places): reserve a table from a restaurant stop

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 4: Privacy text, store text, a look, and the notes

**Files:**
- Modify: `hosting/privacy.html:129`, `docs/app-store-1.2.4.md`, `CLAUDE.md` (a bullet after "**Airport transfers**")

**Interfaces:**
- Consumes: all three plans.
- Produces: nothing new.

- [ ] **Step 1: Name OpenTable in the privacy policy**

In the "Booking links" paragraph, the first sentence becomes:

```html
Buttons such as &ldquo;Book on Booking.com&rdquo;, &ldquo;Find tickets &amp; tours&rdquo; (GetYourGuide or Viator), &ldquo;Find trains &amp; buses&rdquo; (Trip.com or 12Go), &ldquo;Get an eSIM&rdquo; (Airalo), &ldquo;Book a ride from the airport&rdquo; (Welcome Pickups) and &ldquo;Reserve a table&rdquo; (OpenTable) open the partner&rsquo;s own website, with the place, city or country filled in.
```

Don't deploy without the owner's OK.

- [ ] **Step 2: What's New and the review notes**

In `docs/app-store-1.2.4.md`, replace the What's New text with (under Play's 500 characters):

```text
Golden hour and sunset are now on every trip day. Crossing time zones? Before you go has a jet lag plan. Book a ride on the day you land, and reserve a table at restaurants in the US and Canada.

Give a month, get a month: invite a friend from Settings. They get a month of Pro when they join, and you get one when they create their first trip.

Getting started is quicker too, with less to type.
```

In the review notes, before "No new permissions.", add:

```text
New on trips: golden hour and sunset times on each day and a jet lag card in Before you go (general guidance on sleep and daylight, computed on the device, with a note that it isn't medical advice); a link to book an airport ride (Welcome Pickups) on arrival days; a link to reserve a table (OpenTable) on restaurant stops in the US and Canada. Both links open the partner's website.
```

- [ ] **Step 3: Run everything**

Run: `npx jest --watchAll=false && npx tsc --noEmit && npm run lint`

Expected: every suite passes, no type errors, 0 lint errors.

- [ ] **Step 4: Look at it on a simulator, in dark and light**

An existing EAS development build runs it, since nothing here is native: build `b5e5e1f6-2669-4238-ad01-6a44bf4f1b07` (1.2.3, expires 2027-03-23). No new build is needed. Install it on **one** simulator, and start Metro with `npx expo start --dev-client`. If the app isn't signed in, the owner signs in.

Check:
- a restaurant stop in a US city: the button, the second link, and that both open the right page;
- the same on an iPhone SE: the sheet doesn't scroll, so if the second link doesn't fit, hide the address line (`styles.secondary`) first;
- a restaurant in Lisbon: "Reserve or call", unchanged;
- a café in the US: Google Maps;
- a hotel and a museum: unchanged.

Shut down the simulator, Metro and idb afterwards.

- [ ] **Step 5: Run the supernova-design checklist**

Report every line of the pre-ship checklist in `.claude/skills/supernova-design/SKILL.md`, saying which lines don't apply. Fix what fails.

- [ ] **Step 6: Add to CLAUDE.md, right after the "**Airport transfers**" bullet**

```markdown
- **Reserve a table** (spec `docs/superpowers/specs/2026-12-23-reserve-a-table-design.md`; free, no server) — a restaurant stop's place sheet button is "Reserve a table · OpenTable" in the **US and Canada** (`utils/restaurantBooking.ts`; a search by name and city), with "Not on OpenTable? Call or see it on Google Maps" under it (`BookingAction.fallback`); cafés, bakeries, bars and fast food keep Google Maps, as does everywhere else and the globe. Itinerary stops store no country, so the trip page passes the day's city's (`bookingCountry`). OpenTable has no open partner programme for us: assume no commission
```

- [ ] **Step 7: Commit**

```bash
git add hosting/privacy.html docs/app-store-1.2.4.md CLAUDE.md
git commit -m "docs: reserve a table, and the 1.2.4 store text

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

## Self-review notes

- **Spec coverage:**

  | Spec item | Task |
  |---|---|
  | Countries, excluded place types, the link | 1 |
  | The button, the second link, which country counts | 2 |
  | The sheet and the trip page | 3 |
  | Privacy policy, store text | 4 |
- **Ruling (plan-level): the code here was built and tested in a scratch copy first,** task by task, with each test seen failing before its code and passing after. It hasn't been seen on a phone; Task 4 does that.
- **Ruling (plan-level): the store text for all three features is written here,** because this plan runs last.
  - Why: What's New has a 500-character limit on Play, so it has to be written as one piece.
  - Cost if wrong: if this feature is dropped, move Task 4's Step 2 to the airport transfers plan.
