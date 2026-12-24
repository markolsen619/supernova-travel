# Airport Transfers Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On the day a flight lands at a trip city's airport, show a "Book a ride from the airport" row that opens that city's Welcome Pickups page. Also make the affiliate tags we already have reach store builds.

**Architecture:** No server. The app ships a generated table of airports Welcome Pickups' cities cover, and a pure rule decides which days get a row.
- **`utils/partnerLinks.ts`:** the affiliate link templates, now read in one place and one variable at a time (Task 1 fixes a bug that left them all empty in store builds).
- **`data/transferCities.ts`:** airport code → page name and position, built by a script from a checked-in list of Welcome Pickups' cities.
- **`utils/airportTransfer.ts`:** which flights get a ride, on which day, and where in that day's bookings it goes.
- **`components/trip/TransferRow.tsx`:** the row, placed by `DayTimeline`.

**Tech Stack:** TypeScript, React Native (Expo 54), `expo-web-browser`, Jest (pure tests). No new dependency.

**Spec:** `docs/superpowers/specs/2026-12-23-airport-transfers-design.md`

## Global Constraints

**Who and when:**
- Free. Trip members only; upcoming and current trips. No server, no notifications.
- At most one row per airport and day. The arrival day must be on the trip and not before today.
- The link carries only the city's page name and our partner tag, and works before the partner account exists.

**Which flights:**
- The arrival day is on the arrival airport's clock. With no arrival time, or one at or before the departure: the printed `localDate`, else the departure day.
- A connection gets no row: another flight leaves the same airport within **8 hours** of the arrival (**24 hours** from the departure when there's no arrival time).
- The airport is within **100 km** of a trip city. Cities without a position are ignored; if none has one, no rows.
- No row on a day a rental car starts. Cancelled flights don't count.

**The row:** "Book a ride from the airport · Welcome Pickups"; at least 44pt tall; `Taxi` in the transport colour; light haptic; link role. Right after the flight when both are on that day, else at the top of the booked block. Not repeated under "Getting here".

**Link:** `https://www.welcomepickups.com/{slug}/`, through `EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE` when set.

**Code:** `@/` imports; colours through `useTheme()`; stop icons through `activityIcon`; pure logic in `utils/`; no emoji. The repo is public: no keys or partner ids in it.

**Order:** run after `2026-12-23-golden-hour-jet-lag.md` (both edit `app/trip/[id].tsx` and `BeforeYouGoSheet.tsx`; the diffs here are taken on top of it).

## Review Focus

1. **An arrival typed with the wrong date, before the departure.** The ride still shows, on the departure day. Pinned in Task 3 (`an arrival before the departure, typed with the wrong date, counts as none`).
2. **Two members landing at the same airport at different times.** One row, not two, under the later flight. Pinned in Task 3 (`two members landing there at different times: one row, under the later flight`).
3. **A flight already marked completed on the day it lands.** That's when the ride is needed, so the row stays. Pinned in Task 3 (`a flight already marked completed keeps its row that day, when the ride is needed`).
4. **Landing after midnight in another time zone.** The row goes on the day it lands there, not the phone's day. Pinned in Task 3 (`an overnight flight: the day it lands, on the arrival airport’s clock`).
5. **A partner tag that works in development and is empty in the store.** This is today's bug. Pinned in Task 1 (`every template’s value is written into the app`, `no screen passes the whole process.env, which is empty there`).

Known and not tested: one member's flight out within 8 hours of another member's arrival makes that arrival look like a connection, so its row is missing. Left as is, since a missing row does less harm than a wrong one.

---

### Task 1: Affiliate tags that reach store builds

**Files:**
- Modify: `utils/partnerLinks.ts`, `components/trip/BeforeYouGoSheet.tsx`, `app/trip/[id].tsx` (import; the `linkTemplatesFromEnv(process.env)` const, ~line 198), `.env.local.example`, `CLAUDE.md` (Environment table)
- Test: `__tests__/utils/partnerTemplates.test.ts` (new), `__tests__/utils/esim.test.ts`, `__tests__/utils/trainLinks.test.ts`

**Interfaces:**
- Consumes: nothing new.
- Produces: `LinkTemplates = Record<'airalo' | 'tripcom' | 'twelveGo' | 'welcomePickups', string | null>`; `PARTNER_TEMPLATES: LinkTemplates`, the one place the app reads templates. `linkTemplatesFromEnv(env)` stays, for tests.

**The bug:** Expo's production compile replaces only direct reads such as `process.env.EXPO_PUBLIC_X`. Both screens pass the whole `process.env` object, which is empty in a store build, so every Airalo, Trip.com and 12Go link goes out without a tag. Confirmed 2026-12-23 on production bundles: a probe value was missing before this change and present after it.

- [ ] **Step 1: Write the failing test**

`__tests__/utils/partnerTemplates.test.ts`:

```ts
import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';
import { transformSync } from '@babel/core';
import { linkTemplatesFromEnv } from '@/utils/partnerLinks';

const NAMES = ['EXPO_PUBLIC_AIRALO_LINK_TEMPLATE', 'EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE', 'EXPO_PUBLIC_12GO_LINK_TEMPLATE', 'EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE'];

/** A store build has no `process.env`: Expo writes in only the values read by name. This compiles the file as a store build does. */
function storeBuild(file: string): string {
  const caller = { name: 'metro', platform: 'ios', isDev: false, engine: 'hermes', supportsStaticESM: false } as never;
  return transformSync(readFileSync(file, 'utf8'), { filename: file, configFile: false, babelrc: false, presets: ['babel-preset-expo'], caller })!.code!;
}

describe('partner templates in a store build', () => {
  const before = { ...process.env };
  afterEach(() => { process.env = { ...before }; });

  it('every template’s value is written into the app', () => {
    for (const n of NAMES) process.env[n] = `https://${n.toLowerCase()}.test/{url}`;
    const code = storeBuild('utils/partnerLinks.ts');
    for (const n of NAMES) expect(code).toContain(`https://${n.toLowerCase()}.test/{url}`);
  });

  it('no screen passes the whole process.env, which is empty there', () => {
    const files = ['app', 'components', 'hooks', 'services', 'utils'].flatMap((dir) =>
      (readdirSync(dir, { recursive: true }) as string[]).filter((f) => /\.tsx?$/.test(f)).map((f) => join(dir, f)),
    );
    expect(files.length).toBeGreaterThan(200);
    expect(files.filter((f) => readFileSync(f, 'utf8').includes('(process.env)'))).toEqual([]);
  });
});

describe('the Welcome Pickups template', () => {
  it('set, blank and missing', () => {
    const read = (v?: string) => linkTemplatesFromEnv({ EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE: v }).welcomePickups;
    expect(read(' x{url} ')).toBe('x{url}');
    expect(read('  ')).toBeNull();
    expect(read()).toBeNull();
  });
});
```

`__tests__/utils/esim.test.ts`:

```diff
@@ -1,7 +1,7 @@
 import { applyTemplate, linkTemplatesFromEnv } from '@/utils/partnerLinks';
 import { airaloUrl, esimHomeLine } from '@/utils/esim';
 
-const none = { airalo: null, tripcom: null, twelveGo: null };
+const none = { airalo: null, tripcom: null, twelveGo: null, welcomePickups: null };
 const trip = (codes: string[], startDay: string | null) => ({
   id: 't1', destination: { countryCode: codes[0] }, additionalDestinations: codes.slice(1).map((c) => ({ countryCode: c })), startDay, startDate: null, endDate: null,
 }) as never;
@@ -15,7 +15,7 @@ describe('partner link templates', () => {
     expect(applyTemplate('https://www.airalo.com/japan-esim', '{raw}?ref=abc')).toBe('https://www.airalo.com/japan-esim?ref=abc');
   });
   it('reads the templates from build settings, blank = none', () => {
-    expect(linkTemplatesFromEnv({ EXPO_PUBLIC_AIRALO_LINK_TEMPLATE: ' x{url} ', EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE: '' })).toEqual({ airalo: 'x{url}', tripcom: null, twelveGo: null });
+    expect(linkTemplatesFromEnv({ EXPO_PUBLIC_AIRALO_LINK_TEMPLATE: ' x{url} ', EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE: '' })).toMatchObject({ airalo: 'x{url}', tripcom: null, twelveGo: null });
   });
 });
```

`__tests__/utils/trainLinks.test.ts`:

```diff
@@ -3,7 +3,7 @@ import { applyTemplate, linkTemplatesFromEnv } from '@/utils/partnerLinks';
 
 // Owner 2026-11-12: Omio isn't on Travelpayouts for this account, impact.com declined us and Trainline isn't listed, so
 // trains go to Trip.com in Europe and 12Go in Asia (Travelpayouts), chosen by country like tours (GetYourGuide/Viator).
-const none = { airalo: null, tripcom: null, twelveGo: null };
+const none = { airalo: null, tripcom: null, twelveGo: null, welcomePickups: null };
 const prague = { name: 'Prague', countryCode: 'CZ', lat: 50.0755, lng: 14.4378 };
 const budapest = { name: 'Budapest', countryCode: 'HU', lat: 47.4979, lng: 19.0402 };
 const bangkok = { name: 'Bangkok', countryCode: 'TH', lat: 13.7563, lng: 100.5018 };
@@ -60,7 +60,7 @@ describe('trainLink', () => {
 
 describe('partner templates', () => {
   it('reads the Trip.com and 12Go templates from build settings', () => {
-    expect(linkTemplatesFromEnv({ EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE: 'a{url}', EXPO_PUBLIC_12GO_LINK_TEMPLATE: ' b{raw} ' })).toEqual({ airalo: null, tripcom: 'a{url}', twelveGo: 'b{raw}' });
+    expect(linkTemplatesFromEnv({ EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE: 'a{url}', EXPO_PUBLIC_12GO_LINK_TEMPLATE: ' b{raw} ' })).toMatchObject({ airalo: null, tripcom: 'a{url}', twelveGo: 'b{raw}' });
     expect(applyTemplate('x', null)).toBe('x');
   });
 });
```

- [ ] **Step 2: Run them to make sure they fail**

Run: `npx jest __tests__/utils/partnerTemplates.test.ts __tests__/utils/esim.test.ts __tests__/utils/trainLinks.test.ts --watchAll=false`

Expected: 3 failed ("every template’s value is written into the app", "no screen passes the whole process.env, which is empty there", "set, blank and missing"), 17 passed.

- [ ] **Step 3: Read each value by name, in one place**

`utils/partnerLinks.ts`:

```diff
@@ -1,15 +1,29 @@
 /**
- * Affiliate tagging for Airalo, Trip.com and 12Go (spec 2026-11-12) as build-setting templates, so signing up needs
- * no code: `{url}` = the target URL-encoded (a network's redirect wrapper, e.g. Travelpayouts' tp.media), `{raw}` =
- * the target as is (append parameters). No template → the plain link (works, earns nothing). Pure.
+ * Affiliate tagging for Airalo, Trip.com, 12Go (spec 2026-11-12) and Welcome Pickups (2026-12-23) as build-setting
+ * templates, so signing up needs no code: `{url}` = the target URL-encoded (a network's redirect wrapper, e.g.
+ * Travelpayouts' tp.media), `{raw}` = the target as is (append parameters). No template → the plain link (works, earns
+ * nothing). Pure.
  */
-export type LinkTemplates = { airalo: string | null; tripcom: string | null; twelveGo: string | null };
+export type LinkTemplates = Record<'airalo' | 'tripcom' | 'twelveGo' | 'welcomePickups', string | null>;
 
 export function linkTemplatesFromEnv(env: Record<string, string | undefined>): LinkTemplates {
   const v = (k: string) => (env[k] && env[k]!.trim() ? env[k]!.trim() : null);
-  return { airalo: v('EXPO_PUBLIC_AIRALO_LINK_TEMPLATE'), tripcom: v('EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE'), twelveGo: v('EXPO_PUBLIC_12GO_LINK_TEMPLATE') };
+  return {
+    airalo: v('EXPO_PUBLIC_AIRALO_LINK_TEMPLATE'),
+    tripcom: v('EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE'),
+    twelveGo: v('EXPO_PUBLIC_12GO_LINK_TEMPLATE'),
+    welcomePickups: v('EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE'),
+  };
 }
 
+/** Each one read by name: a store build has no environment, Expo writes in only the values it finds named in the code. */
+export const PARTNER_TEMPLATES = linkTemplatesFromEnv({
+  EXPO_PUBLIC_AIRALO_LINK_TEMPLATE: process.env.EXPO_PUBLIC_AIRALO_LINK_TEMPLATE,
+  EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE: process.env.EXPO_PUBLIC_TRIPCOM_LINK_TEMPLATE,
+  EXPO_PUBLIC_12GO_LINK_TEMPLATE: process.env.EXPO_PUBLIC_12GO_LINK_TEMPLATE,
+  EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE: process.env.EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE,
+});
+
 export function applyTemplate(url: string, template: string | null): string {
   if (!template) return url;
   if (template.includes('{url}')) return template.replace('{url}', encodeURIComponent(url));
```

`components/trip/BeforeYouGoSheet.tsx`:

```diff
@@ -6,11 +6,10 @@ import { Car, Drop, HandCoins, Money, Phone, Plug, SimCard, X, type Icon } from
 import { useTheme } from '@/hooks/useTheme';
 import { countryRows, type CountryRow } from '@/utils/beforeYouGo';
 import { airaloUrl } from '@/utils/esim';
-import { linkTemplatesFromEnv } from '@/utils/partnerLinks';
+import { PARTNER_TEMPLATES } from '@/utils/partnerLinks';
 import { JetLagCard } from '@/components/trip/JetLagCard';
 import type { JetLagPlan } from '@/utils/jetLag';
 
-const TEMPLATES = linkTemplatesFromEnv(process.env);
 const ROW_ICONS: Record<CountryRow['kind'], Icon> = { plugs: Plug, money: Money, tipping: HandCoins, emergency: Phone, driving: Car, water: Drop };
 
 /**
@@ -21,7 +20,7 @@ const ROW_ICONS: Record<CountryRow['kind'], Icon> = { plugs: Plug, money: Money,
 export function BeforeYouGoSheet({ visible, countries, home, jetLag, onClose }: { visible: boolean; countries: string[]; home: string | null; jetLag: JetLagPlan | null; onClose: () => void }) {
   const { colors } = useTheme();
   const insets = useSafeAreaInsets();
-  const sections = useMemo(() => countries.map((code) => ({ ...countryRows(code, home), esim: airaloUrl(code, TEMPLATES) })), [countries, home]);
+  const sections = useMemo(() => countries.map((code) => ({ ...countryRows(code, home), esim: airaloUrl(code, PARTNER_TEMPLATES) })), [countries, home]);
 
   const open = useCallback((url: string) => {
     Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
```

`app/trip/[id].tsx`:

```diff
@@ -80,7 +80,7 @@ import { GoldenHourLine } from '@/components/ui/GoldenHourLine';
 import { useJetLag } from '@/hooks/useJetLag';
 import { dayCountry } from '@/utils/holidays';
 import { trainLink, type LegCity } from '@/utils/trainLinks';
-import { linkTemplatesFromEnv } from '@/utils/partnerLinks';
+import { PARTNER_TEMPLATES } from '@/utils/partnerLinks';
 import { manualSearchQuery, selectStopsToGround, typedStopMatches } from '@/utils/groundingQueue';
 import { tidyPlan } from '@/utils/tidyDays';
 import { venueTitle } from '@/utils/venueTitle';
@@ -195,9 +195,6 @@ function AnimatedDaySection({
  */
 const HEADER_ICON = LightColors.text.primary;
 
-
-// Affiliate link templates (spec 2026-11-12) — build settings; unset = plain links.
-const PARTNER_TEMPLATES = linkTemplatesFromEnv(process.env);
 export default function TripDetailScreen() {
   const { id, video, wishVideo, wishPlace, beforeYouGo } = useLocalSearchParams<{ id: string; video?: string; wishVideo?: string; wishPlace?: string; beforeYouGo?: string }>();
   const router = useRouter();
```

- [ ] **Step 4: Run them to make sure they pass**

Run: `npx jest __tests__/utils/partnerTemplates.test.ts __tests__/utils/esim.test.ts __tests__/utils/trainLinks.test.ts --watchAll=false && npx tsc --noEmit`

Expected: 20 passed, 3 suites; no type errors.

- [ ] **Step 5: Document the new variable**

In `.env.local.example`, after `EXPO_PUBLIC_12GO_LINK_TEMPLATE=`:

```text
EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE=
```

In `CLAUDE.md`'s Environment table, the row that starts `` `EXPO_PUBLIC_AIRALO_LINK_TEMPLATE` ``: add `` / `EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE` `` to the first cell, change "eSIM and train links (all three via Travelpayouts)" to "eSIM, train and airport ride links (all via Travelpayouts)", and end the last cell with:

```markdown
Read them only through `PARTNER_TEMPLATES`: a store build fills in only direct `process.env.EXPO_PUBLIC_X` reads, so passing the whole `process.env` gives empty values (this lost every tag until 1.2.4)
```

- [ ] **Step 6: Commit**

```bash
git add utils/partnerLinks.ts components/trip/BeforeYouGoSheet.tsx 'app/trip/[id].tsx' .env.local.example CLAUDE.md __tests__/utils/partnerTemplates.test.ts __tests__/utils/esim.test.ts __tests__/utils/trainLinks.test.ts
git commit -m "fix(partners): affiliate link templates reach store builds

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 2: The airports Welcome Pickups covers

**Files:**
- Create: `scripts/data/welcome-pickups-cities.txt`, `scripts/build-transfer-cities.mjs`, `data/transferCities.ts` (generated)
- Test: `__tests__/utils/transferCities.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `TRANSFER_CITIES: Record<string, [slug: string, lat: number, lng: number]>`, keyed by IATA code; the position is the airport's.

- [ ] **Step 1: Write the failing test**

`__tests__/utils/transferCities.test.ts`:

```ts
import { TRANSFER_CITIES } from '@/data/transferCities';

describe('the transfer table', () => {
  const slug = (code: string) => TRANSFER_CITIES[code]?.[0];
  it('the city’s own airports further out', () => {
    expect(['NRT', 'ICN', 'KUL', 'MXP', 'BGY', 'BVA', 'LGW', 'STN', 'LTN', 'CRL', 'JRO', 'BSL'].map(slug)).toEqual([
      'tokyo', 'seoul', 'kuala-lumpur', 'milan', 'milan', 'paris', 'london', 'london', 'london', 'brussels', 'arusha', slug('MLH'),
    ]);
  });
  it('islands and regions named by hand', () => {
    expect(['JTR', 'PMI', 'DPS', 'FNC', 'MLA'].every((c) => !!slug(c))).toBe(true);
    expect(slug('KIX')).toBe('osaka');
    expect(slug('DXB')).toBe('dubai');
  });
  it('left out: another place’s airport, or one the city’s page doesn’t name', () => {
    for (const c of ['OAK', 'FLL', 'BUR', 'LGB', 'CZM', 'YYJ', 'PVD', 'PKX']) expect(slug(c)).toBeUndefined();
  });
  it('every row is a page name and a position', () => {
    for (const [code, [s, lat, lng]] of Object.entries(TRANSFER_CITIES)) {
      expect(code).toMatch(/^[A-Z]{3}$/);
      expect(s).toMatch(/^[a-z0-9-]+$/);
      expect(Math.abs(lat) <= 90 && Math.abs(lng) <= 180).toBe(true);
    }
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx jest __tests__/utils/transferCities.test.ts --watchAll=false`

Expected: FAIL, "Cannot find module '@/data/transferCities'".

- [ ] **Step 3: The city list and the script**

The list was read from Welcome Pickups' own site on 2026-12-23. Don't fetch it again: the site refuses bulk requests.

`scripts/data/welcome-pickups-cities.txt`:

```text
# Cities with a page on welcomepickups.com (https://www.welcomepickups.com/{slug}/), read from the site's own
# list on 2026-12-23: 374 cities. One line per country code: CC:slug,slug,…
# Read by scripts/build-transfer-cities.mjs. Hong Kong is listed under CN on the site.
GR:athens,santorini,skiathos,crete,thessaloniki,rhodes,corfu,mykonos,kos,zakynthos,paros,naxos,samos,kalamata,kavala,kefalonia,lesvos,aktion
FR:paris,nice,marseille,bordeaux,lyon,toulouse,bastia,montpellier,biarritz,nantes,strasbourg,lille,rennes,figari,saintmartin
ES:madrid,barcelona,mallorca,ibiza,seville,granada,valencia,malaga,alicante,bilbao,gran-canaria,tenerife,lanzarote,murcia,almeria,santiago-de-compostela,san-sebastian,zaragoza,vigo,oviedo,jerez,girona,tarragona
IT:rome,milan,florence,venice,bologna,naples,catania,palermo,cagliari,bari,turin,olbia,verona,pisa,genoa,rimini,brindisi
NL:amsterdam,rotterdam,eindhoven
CN:hong-kong,beijing,shanghai,guangzhou
DE:berlin,munich,frankfurt,stuttgart,hamburg,dusseldorf,cologne,hannover
CY:cyprus
GB:london,edinburgh,manchester,bristol,glasgow,birmingham,belfast,liverpool,cardiff,leeds,southampton,newcastle-upon-tyne
AT:vienna,salzburg,graz,innsbruck
CZ:prague,brno
HU:budapest
PT:lisbon,porto,faro,madeira,ponta-delgada
IL:tel-aviv
LB:beirut
HR:dubrovnik,split,zadar,zagreb,pula
TR:istanbul,antalya,cappadocia,bodrum,izmir,dalaman,ankara,trabzon
SG:singapore
CH:zurich,geneva,basel
AR:buenos-aires,mendoza
MY:kuala-lumpur,kota-kinabalu,penang,langkawi,johor-bahru,tawau
TH:phuket,bangkok,chiang-mai,krabi,koh-samui
AU:sydney,melbourne,adelaide,gold-coast,perth,brisbane,cairns
PL:krakow,warsaw,katowice,gdansk,wroclaw,poznan
US:new-york,honolulu,las-vegas,los-angeles,miami,orlando,boston,san-jose-ca,denver,washington,chicago,dallas,san-diego,austin,seattle,tampa,atlanta,detroit,phoenix,philadelphia,houston,new-orleans,nashville,savannah,portland,minneapolis,san-antonio,baltimore,buffalo,san-francisco
RO:bucharest
AE:abu-dhabi,dubai,sharjah
IE:dublin
MX:mexico-city,cancun,puerto-vallarta,cabo-san-lucas,mazatlan,monterrey,tijuana,guadalajara,oaxaca,merida,puerto-escondido,huatulco
ZA:cape-town,johannesburg,durban
BE:brussels
MA:casablanca,marrakech,tangier,rabat,fes,agadir
JO:amman
ID:bali,jakarta,surabaya,medan,lombok,yogyakarta
RS:belgrade
CO:bogota,medellin,cartagena,cali,santa-marta,san-andres,barranquilla,pereira
SK:bratislava
DK:copenhagen,billund
QA:doha
VN:hanoi,ho-chi-minh,da-nang,nha-trang,phu-quoc
PE:lima,cusco
MT:malta
KE:nairobi
IN:delhi,bangalore,cochin,mumbai,hyderabad,chennai,goa,jaipur
BR:rio-de-janeiro,sao-paulo,fortaleza,porto-alegre,recife,salvador,florianopolis
CL:santiago
KR:seoul,busan
BG:sofia,burgas,varna
SE:stockholm,gothenburg
JP:tokyo,osaka,sapporo
CA:toronto,montreal,vancouver,calgary,ottawa,quebec,hamilton
EG:cairo,hurghada,sharm-el-sheikh,luxor,alexandria,marsa-alam
FI:helsinki,rovaniemi
NZ:auckland,christchurch,wellington,queenstown
TN:tunis,djerba,monastir,hammamet
DO:santo-domingo,punta-cana
NO:oslo,tromso,bergen,stavanger
JM:montego-bay,kingston
AG:antigua
PR:san-juan
SI:ljubljana
MU:mauritius
BS:nassau
AW:aruba
IS:reykjavik
LV:riga
AL:tirana
PH:manila,cebu,puerto-princesa,davao,boracay
TW:taipei
KH:siem-reap,phnom-penh
TZ:zanzibar,dar-es-salaam,arusha
LT:vilnius
EE:tallinn
MK:skopje
ME:podgorica,tivat
BA:sarajevo
LU:luxembourg
CW:curacao
BH:bahrain
EC:quito
NP:kathmandu
SA:riyadh,dammam,jeddah,madinah
KW:kuwait
NG:lagos
DZ:algiers
LK:colombo
OM:muscat,salalah
PA:panama
VI:saint-thomas
SV:san-salvador
BZ:belize
MD:chisinau
BO:la-paz,santa-cruz-de-la-sierra
SC:mahe
AZ:baku
KZ:almaty,astana
GE:tbilisi,kutaisi
LC:saint-lucia
AM:yerevan
UZ:tashkent
FJ:nadi
PF:tahiti
NI:managua
TT:port-of-spain
CR:san-jose
UY:montevideo
GT:guatemala
TC:providenciales
ET:addis-ababa
PY:asuncion
PK:lahore
GP:guadeloupe
BB:barbados
MQ:martinique
BD:dhaka
LA:vientiane
```

`scripts/build-transfer-cities.mjs`:

```js
#!/usr/bin/env node
/**
 * Builds data/transferCities.ts: which Welcome Pickups city page serves an airport (spec 2026-12-23 airport transfers).
 *
 *   curl -sSL -o /tmp/airports.json https://raw.githubusercontent.com/mwgg/Airports/master/airports.json
 *   curl -sSL -o /tmp/cities15000.zip https://download.geonames.org/export/dump/cities15000.zip && unzip -o -d /tmp /tmp/cities15000.zip
 *   node scripts/build-transfer-cities.mjs /tmp/airports.json /tmp/cities15000.txt
 *
 * Each airport gets its own city if that is listed (Dubai's DXB is nearer to Sharjah's centre), else the nearest
 * listed city in its country, within 40 km. 80 km added airports that belong to another place (Cozumel to Cancún,
 * Victoria to Vancouver), so the ones further out are named by hand below.
 * Sources: mwgg/Airports (MIT, © 2014 mwgg), GeoNames (CC BY 4.0), scripts/data/welcome-pickups-cities.txt.
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [airportsPath, citiesPath] = process.argv.slice(2);
if (!airportsPath || !citiesPath) { console.error('Usage: node scripts/build-transfer-cities.mjs <airports.json> <cities15000.txt>'); process.exit(1); }

const MAX_KM = 40;
const READ_KM = 25;

/** Airports beyond 40 km that are still the city's own, and pages the name match can't find (mostly islands). */
const BY_HAND = {
  // Further out
  tokyo: 'NRT', seoul: 'ICN', 'kuala-lumpur': 'KUL', milan: 'MXP BGY', paris: 'BVA', london: 'LGW STN LTN', brussels: 'CRL', arusha: 'JRO',
  // Named after an island or region
  santorini: 'JTR', skiathos: 'JSI', crete: 'HER CHQ', mykonos: 'JMK', zakynthos: 'ZTH', paros: 'PAS', naxos: 'JNX', samos: 'SMI', kefalonia: 'EFL',
  lesvos: 'MJT', aktion: 'PVK', figari: 'FSC', saintmartin: 'SXM SFG', mallorca: 'PMI', 'gran-canaria': 'LPA', lanzarote: 'ACE', cyprus: 'LCA PFO',
  madeira: 'FNC', cappadocia: 'NAV ASR', huatulco: 'HUX', bali: 'DPS', lombok: 'LOP', billund: 'BLL', malta: 'MLA', 'marsa-alam': 'RMF',
  queenstown: 'ZQN', antigua: 'ANU', mauritius: 'MRU', aruba: 'AUA', boracay: 'MPH KLO', tivat: 'TIV', curacao: 'CUR', bahrain: 'BAH',
  'saint-lucia': 'UVF SLU', tahiti: 'PPT', guadeloupe: 'PTP', barbados: 'BGI', martinique: 'FDF',
  // The same airport as Mulhouse's MLH
  basel: 'BSL',
};
/** Within 40 km, but not for that city. */
const LEFT_OUT = new Set([
  // The city's page doesn't mention them, or wasn't checked
  'OAK', 'FLL', 'BUR', 'LGB',
  // Across the water from the city
  'BWK', 'ISJ', 'JKL', 'MNF', 'NCA', 'PIC', 'PTF', 'RTS', 'WIK',
  // Another city's airport
  'ANR', 'BOH', 'MZL', 'POT',
]);

const fold = (s) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const km = (aLat, aLng, bLat, bLng) => {
  const r = Math.PI / 180;
  const h = Math.sin(((bLat - aLat) * r) / 2) ** 2 + Math.cos(aLat * r) * Math.cos(bLat * r) * Math.sin(((bLng - aLng) * r) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// GeoNames: every name a city goes by → where it is, the most populous one winning.
const places = {};
for (const line of readFileSync(citiesPath, 'utf8').trim().split('\n')) {
  const c = line.split('\t');
  for (const name of new Set([c[1], c[2], ...c[3].split(',')].map(fold))) (places[c[8] + name] ??= []).push({ pop: +c[14], lat: +c[4], lng: +c[5] });
}

const slugs = new Set();
const listed = [];
const unmatched = [];
for (const line of readFileSync('scripts/data/welcome-pickups-cities.txt', 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  const [cc, list] = line.trim().split(':');
  for (const slug of list.split(',')) {
    slugs.add(slug);
    const country = slug === 'hong-kong' ? 'HK' : cc;
    const hits = places[country + slug] ?? places[`${country}${slug}-city`] ?? places[country + slug.replace(/-ca$/, '')];
    if (hits) listed.push({ slug, country, ...hits.reduce((a, b) => (b.pop > a.pop ? b : a)) });
    else unmatched.push(slug);
  }
}

const byCode = new Map();
for (const a of Object.values(JSON.parse(readFileSync(airportsPath, 'utf8')))) {
  if (a.iata && /^[A-Z]{3}$/.test(a.iata) && typeof a.lat === 'number' && typeof a.lon === 'number') byCode.set(a.iata, a);
}

const table = {};
const put = (code, slug) => {
  const a = byCode.get(code);
  if (!a) throw new Error(`${code} isn't in the airport list`);
  if (!slugs.has(slug)) throw new Error(`${slug} isn't in the city list`);
  table[code] = [slug, Math.round(a.lat * 100) / 100, Math.round(a.lon * 100) / 100];
};

const toRead = [];
for (const [code, a] of byCode) {
  if (LEFT_OUT.has(code)) continue;
  const own = fold(a.city ?? '');
  let best = null;
  for (const c of listed) {
    if (c.country !== a.country) continue;
    const d = km(a.lat, a.lon, c.lat, c.lng);
    if (d > MAX_KM) continue;
    const isOwn = c.slug === own;
    if (!best || (isOwn && !best.isOwn) || (isOwn === best.isOwn && d < best.d)) best = { slug: c.slug, d, isOwn };
  }
  if (!best) continue;
  put(code, best.slug);
  if (best.d > READ_KM) toRead.push(`${code} → ${best.slug} (${Math.round(best.d)} km, ${a.name}, ${a.city})`);
}
const automatic = Object.keys(table).length;
for (const [slug, codes] of Object.entries(BY_HAND)) for (const code of codes.split(' ')) put(code, slug);

const sorted = Object.fromEntries(Object.keys(table).sort().map((k) => [k, table[k]]));
const body = `/** Generated by scripts/build-transfer-cities.mjs from welcomepickups.com's city list, mwgg/Airports (MIT, © 2014 mwgg) and GeoNames (CC BY 4.0). Do not edit by hand. */
export const TRANSFER_CITIES: Record<string, [slug: string, lat: number, lng: number]> = ${JSON.stringify(sorted)};
`;
writeFileSync('data/transferCities.ts', body);

const byHand = new Set(Object.keys(BY_HAND));
console.log(`${Object.keys(sorted).length} airports (${automatic} automatic), ${body.length} bytes`);
console.log(`Listed cities with no position and no airport named by hand: ${unmatched.filter((s) => !byHand.has(s)).join(', ') || 'none'}`);
console.log(`\nBetween ${READ_KM} and ${MAX_KM} km, read these:\n${toRead.sort().join('\n')}`);
```

- [ ] **Step 4: Build the table**

Download the two source files with the commands in the script's header comment, into a temporary folder outside the repo, then run:

`node scripts/build-transfer-cities.mjs <airports.json> <cities15000.txt>`

Expected: a list of matches between 25 and 40 km to read through, then `671 airports (615 automatic), 21083 bytes`, and a new `data/transferCities.ts`. Newer downloads can shift the count by a few; the tests decide whether it's right. Don't commit the downloads.

- [ ] **Step 5: Run the test to make sure it passes**

Run: `npx jest __tests__/utils/transferCities.test.ts --watchAll=false`

Expected: 4 passed.

- [ ] **Step 6: Commit**

```bash
git add scripts/data/welcome-pickups-cities.txt scripts/build-transfer-cities.mjs data/transferCities.ts __tests__/utils/transferCities.test.ts
git commit -m "feat(trips): the airports Welcome Pickups covers

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 3: Which flights get a ride

**Files:**
- Create: `utils/airportTransfer.ts`
- Test: `__tests__/utils/airportTransfer.test.ts`

**Interfaces:**
- Consumes: `TRANSFER_CITIES` (Task 2); `TripBooking`, `DayBooking` (`utils/bookingDays`).
- Produces:
  - `TransferLink = { dayId: string; airport: string; url: string }`
  - `transferLinks(days: { id: string; date: Date | null }[], cities: { lat; lng }[], bookings: TripBooking[], today: string, template: string | null): TransferLink[]`
  - `transferPlace(rides: TransferLink[], rows: DayBooking[]): { top: TransferLink[]; after: Record<number, TransferLink[]> }`, where `after` is keyed by the row's index

- [ ] **Step 1: Write the failing test**

`__tests__/utils/airportTransfer.test.ts`:

```ts
import { transferLinks, transferPlace } from '@/utils/airportTransfer';
import type { DayBooking, TripBooking } from '@/utils/bookingDays';
import type { BoardingPass, Reservation } from '@/types';

const d = (iso: string) => new Date(`${iso}T00:00:00`);
const days = [
  { id: 'd1', date: d('2027-03-10') },
  { id: 'd2', date: d('2027-03-11') },
  { id: 'd3', date: d('2027-03-12') },
  { id: 'd4', date: d('2027-03-13') },
];
const kyoto = { lat: 35.0116, lng: 135.7681 };
const tokyo = { lat: 35.6762, lng: 139.6503 };
const today = '2027-03-01';
const osakaLink = 'https://www.welcomepickups.com/osaka/';

const flight = (over: Partial<BoardingPass>): TripBooking => ({
  kind: 'boarding_pass',
  item: { id: 'p1', status: 'upcoming', origin: 'HND', destination: 'KIX', departureTime: '2027-03-10T01:00:00Z', ...over } as unknown as BoardingPass,
});
const car = (over: Partial<Reservation>): TripBooking => ({
  kind: 'reservation', item: { id: 'r1', type: 'rental_car', title: 'Toyota', checkIn: '2027-03-10', ...over } as unknown as Reservation,
});
const links = (bookings: TripBooking[], cities: { lat: number | null; lng: number | null }[] = [kyoto], on = today) =>
  transferLinks(days, cities, bookings, on, null);

describe('transferLinks: the arrival day', () => {
  it('a flight landing the day it leaves', () => {
    expect(links([flight({ arrivalTime: '2027-03-10T02:20:00Z' })])).toEqual([{ dayId: 'd1', airport: 'KIX', url: osakaLink }]);
  });
  it('an overnight flight: the day it lands, on the arrival airport’s clock', () => {
    // Leaves Los Angeles March 10, 1:00 PM; lands in Osaka March 11, 6:00 PM.
    expect(links([flight({ origin: 'LAX', departureTime: '2027-03-10T21:00:00Z', arrivalTime: '2027-03-11T09:00:00Z' })])).toEqual([
      { dayId: 'd2', airport: 'KIX', url: osakaLink },
    ]);
  });
  it('no arrival time: the day it leaves, as printed', () => {
    expect(links([flight({ localDate: '2027-03-11' })])[0].dayId).toBe('d2');
    expect(links([flight({ origin: 'LAX', departureTime: '2027-03-11T04:00:00Z' })])[0].dayId).toBe('d1');
  });
  it('an unreadable arrival time counts as none', () => {
    expect(links([flight({ arrivalTime: 'soon' })])[0].dayId).toBe('d1');
  });
  it('an arrival before the departure, typed with the wrong date, counts as none', () => {
    const typed = flight({ origin: 'LAX', departureTime: '2027-03-11T04:00:00Z', localDate: '2027-03-10', arrivalTime: '2027-03-09T09:00:00Z' });
    expect(links([typed])[0]?.dayId).toBe('d1');
    const next = flight({ id: 'p2', origin: 'KIX', destination: 'OKA', departureTime: '2027-03-11T18:00:00Z' });
    expect(links([typed, next])).toEqual([]);
  });
  it('a flight already marked completed keeps its row that day, when the ride is needed', () => {
    expect(links([flight({ status: 'completed' })], [kyoto], '2027-03-10')).toHaveLength(1);
  });
  it('still there on the day itself, gone the day after', () => {
    expect(links([flight({})], [kyoto], '2027-03-10')).toHaveLength(1);
    expect(links([flight({})], [kyoto], '2027-03-11')).toEqual([]);
  });
  it('nothing when the arrival isn’t one of the trip’s days', () => {
    expect(links([flight({ localDate: '2027-03-09' })])).toEqual([]);
    expect(transferLinks([{ id: 'd1', date: null }], [kyoto], [flight({})], today, null)).toEqual([]);
  });
});

describe('transferLinks: which flights', () => {
  const lands = flight({ arrivalTime: '2027-03-10T02:20:00Z' });
  it('a connection: the next flight leaves the same airport within 8 hours', () => {
    const next = (departureTime: string) => flight({ id: 'p2', origin: 'KIX', destination: 'OKA', departureTime });
    expect(links([lands, next('2027-03-10T10:20:00Z')])).toEqual([]);
    expect(links([lands, next('2027-03-10T10:21:00Z')])).toHaveLength(1);
    expect(links([lands, flight({ id: 'p2', origin: 'ITM', destination: 'OKA', departureTime: '2027-03-10T05:00:00Z' })])).toHaveLength(1);
  });
  it('an earlier or cancelled flight out isn’t a connection', () => {
    expect(links([lands, flight({ id: 'p2', origin: 'KIX', destination: 'OKA', departureTime: '2027-03-10T01:30:00Z' })])).toHaveLength(1);
    expect(links([lands, flight({ id: 'p2', origin: 'KIX', destination: 'OKA', departureTime: '2027-03-10T05:00:00Z', status: 'cancelled' })])).toHaveLength(1);
  });
  it('no arrival time: a flight out within 24 hours of leaving counts as a connection', () => {
    const next = (departureTime: string) => flight({ id: 'p2', origin: 'KIX', destination: 'OKA', departureTime });
    expect(links([flight({}), next('2027-03-11T01:00:00Z')])).toEqual([]);
    expect(links([flight({}), next('2027-03-11T01:01:00Z')])).toHaveLength(1);
  });
  it('the flight home, over 100 km from every city', () => {
    expect(links([flight({ origin: 'KIX', destination: 'JFK', localDate: '2027-03-13' })])).toEqual([]);
  });
  it('a cancelled flight, by status or by the airline’s email', () => {
    expect(links([flight({ status: 'cancelled' })])).toEqual([]);
    expect(links([flight({ cancelledByImport: { sentAtMs: 1 } })])).toEqual([]);
  });
  it('an airport Welcome Pickups doesn’t serve', () => {
    expect(links([flight({ destination: 'ZZZ' })])).toEqual([]);
    expect(links([flight({ destination: '' })])).toEqual([]);
  });
  it('a hand-typed lowercase code', () => {
    expect(links([flight({ destination: ' kix ' })])[0].airport).toBe('KIX');
  });
  it('a rental car picked up that day, not one from another day or a cancelled one', () => {
    expect(links([lands, car({})])).toEqual([]);
    expect(links([lands, car({ checkIn: '2027-03-11' })])).toHaveLength(1);
    expect(links([lands, car({ cancelledByImport: { sentAtMs: 1 } })])).toHaveLength(1);
    expect(links([lands, car({ type: 'hotel' })])).toHaveLength(1);
  });
  it('two members on one flight: one row', () => {
    const shared = { ...flight({ id: 'p9', arrivalTime: '2027-03-10T02:20:00Z' }), sharedBy: { uid: 'u2', name: 'Bo', tripId: 't1' } } as TripBooking;
    expect(links([lands, shared])).toHaveLength(1);
  });
  it('a member’s shared flight on its own', () => {
    expect(links([{ ...lands, sharedBy: { uid: 'u2', name: 'Bo', tripId: 't1' } } as TripBooking])).toHaveLength(1);
  });
});

describe('transferLinks: cities', () => {
  it('a multi-city trip: a row for each arrival', () => {
    const rows = links(
      [flight({ origin: 'SFO', destination: 'HND', localDate: '2027-03-10' }), flight({ id: 'p2', origin: 'HND', destination: 'KIX', departureTime: '2027-03-12T03:00:00Z' })],
      [tokyo, kyoto],
    );
    expect(rows).toEqual([
      { dayId: 'd1', airport: 'HND', url: 'https://www.welcomepickups.com/tokyo/' },
      { dayId: 'd3', airport: 'KIX', url: osakaLink },
    ]);
  });
  it('a city with no position is ignored; none with one, no rows', () => {
    expect(links([flight({})], [{ lat: null, lng: null }, kyoto])).toHaveLength(1);
    expect(links([flight({})], [{ lat: null, lng: null }])).toEqual([]);
  });
  it('tagged by the template', () => {
    expect(transferLinks(days, [kyoto], [flight({})], today, 'https://tp.media/r?u={url}')[0].url).toBe('https://tp.media/r?u=https%3A%2F%2Fwww.welcomepickups.com%2Fosaka%2F');
  });
});

describe('transferPlace', () => {
  const ride = { dayId: 'd1', airport: 'KIX', url: osakaLink };
  const row = (booking: TripBooking, role: DayBooking['role'] = 'flight'): DayBooking => ({ booking, role, time: null });
  const hotel = row(car({ type: 'hotel' }), 'check_in');
  it('under the flight that lands there', () => {
    expect(transferPlace([ride], [hotel, row(flight({}))])).toEqual({ top: [], after: { 1: [ride] } });
  });
  it('two members landing there at different times: one row, under the later flight', () => {
    const early = flight({ arrivalTime: '2027-03-10T02:20:00Z' });
    const late = { ...flight({ id: 'p9', origin: 'CTS', departureTime: '2027-03-10T06:00:00Z', arrivalTime: '2027-03-10T08:10:00Z' }), sharedBy: { uid: 'u2', name: 'Bo', tripId: 't1' } } as TripBooking;
    const rides = links([early, late]);
    expect(rides).toHaveLength(1);
    const rows = [early, late].map((booking) => ({ booking })) as DayBooking[];
    expect(transferPlace(rides, rows)).toEqual({ top: [], after: { 1: rides } });
  });
  it('two members on the flight: under the last of them, once', () => {
    expect(transferPlace([ride], [row(flight({})), row(flight({ id: 'p9' })), hotel])).toEqual({ top: [], after: { 1: [ride] } });
  });
  it('at the top when the flight has no row that day', () => {
    expect(transferPlace([ride], [hotel, row(flight({ destination: 'OKA' }))])).toEqual({ top: [ride], after: {} });
    expect(transferPlace([ride], [])).toEqual({ top: [ride], after: {} });
  });
  it('a cancelled flight’s row doesn’t hold it', () => {
    expect(transferPlace([ride], [row(flight({ status: 'cancelled' }))])).toEqual({ top: [ride], after: {} });
  });
});
```

- [ ] **Step 2: Run it to make sure it fails**

Run: `npx jest __tests__/utils/airportTransfer.test.ts --watchAll=false`

Expected: FAIL, "Cannot find module '@/utils/airportTransfer'".

- [ ] **Step 3: Write the module**

`utils/airportTransfer.ts`:

```ts
/**
 * "Book a ride from the airport · Welcome Pickups" on the day you land (spec 2026-12-23): one row per airport and
 * day, from the trip's flights (yours and the ones members share). Not for a connection, the flight home, a day with
 * a rental car, or an airport Welcome Pickups has no page for (data/transferCities.ts, generated). The link carries
 * only the city's page name and our affiliate tag. Pure.
 */
import { TRANSFER_CITIES } from '@/data/transferCities';
import { flightClock } from '@/utils/airportTime';
import type { DayBooking, TripBooking } from '@/utils/bookingDays';
import { parseCalendarDate, toCalendarDate } from '@/utils/calendarDate';
import { applyTemplate } from '@/utils/partnerLinks';
import { haversineMeters } from '@/utils/tripRoutes';
import type { BoardingPass } from '@/types';

export type TransferLink = { dayId: string; airport: string; url: string };

const HOUR_MS = 3_600_000;
/** Leaving the same airport this soon after landing is a connection; longer usually means a night in the city. */
const CONNECTION_MS = 8 * HOUR_MS;
/** Without an arrival time, counted from departure: a long flight plus the 8 hours. */
const CONNECTION_FROM_DEPARTURE_MS = 24 * HOUR_MS;
/** Further than this from every city on the trip, it's the flight home. */
const CITY_MAX_KM = 100;

const cancelled = (b: TripBooking) => !!b.item.cancelledByImport || (b.kind === 'boarding_pass' && b.item.status === 'cancelled');
const code = (iata: string | null | undefined) => (iata ?? '').trim().toUpperCase();

/** The arrival time, or null when there's none or it can't be right (an overnight flight typed with one date). */
function landedAt(p: BoardingPass): number | null {
  const landed = Date.parse(p.arrivalTime ?? '');
  return !Number.isFinite(landed) || landed <= Date.parse(p.departureTime) ? null : landed;
}

function arrivalDay(p: BoardingPass): string | null {
  const landed = landedAt(p) === null ? null : flightClock(p.arrivalTime, code(p.destination));
  return landed?.date ?? p.localDate ?? flightClock(p.departureTime, code(p.origin))?.date ?? null;
}

function isConnection(p: BoardingPass, flights: BoardingPass[]): boolean {
  const landed = landedAt(p);
  const from = landed ?? Date.parse(p.departureTime);
  const within = landed === null ? CONNECTION_FROM_DEPARTURE_MS : CONNECTION_MS;
  return flights.some((f) => {
    if (f.id === p.id || code(f.origin) !== code(p.destination)) return false;
    const gap = Date.parse(f.departureTime) - from;
    return gap >= 0 && gap <= within;
  });
}

export function transferLinks(
  days: { id: string; date: Date | null }[],
  cities: { lat: number | null; lng: number | null }[],
  bookings: TripBooking[],
  today: string,
  template: string | null,
): TransferLink[] {
  const dayByDate = new Map(days.flatMap((day) => (day.date ? [[toCalendarDate(day.date), day.id] as const] : [])));
  const flights: BoardingPass[] = [];
  const carDays = new Set<string>();
  for (const b of bookings) {
    if (cancelled(b)) continue;
    if (b.kind === 'boarding_pass') flights.push(b.item);
    else if (b.item.type === 'rental_car' && b.item.checkIn) {
      const pickUp = parseCalendarDate(b.item.checkIn);
      if (pickUp) carDays.add(toCalendarDate(pickUp));
    }
  }
  const out = new Map<string, TransferLink>();
  for (const p of flights) {
    const airport = code(p.destination);
    const served = TRANSFER_CITIES[airport];
    const date = arrivalDay(p);
    const dayId = date ? dayByDate.get(date) : undefined;
    if (!served || !date || !dayId || date < today || carDays.has(date) || isConnection(p, flights)) continue;
    const [slug, lat, lng] = served;
    const near = cities.some((c) => c.lat != null && c.lng != null && haversineMeters({ lat: c.lat, lng: c.lng }, { lat, lng }) <= CITY_MAX_KM * 1000);
    if (near) out.set(`${dayId}_${airport}`, { dayId, airport, url: applyTemplate(`https://www.welcomepickups.com/${slug}/`, template) });
  }
  return [...out.values()];
}

/** Where a day's rides go among its booking rows: under the last flight landing at that airport, else at the top. */
export function transferPlace(rides: TransferLink[], rows: DayBooking[]): { top: TransferLink[]; after: Record<number, TransferLink[]> } {
  const top: TransferLink[] = [];
  const after: Record<number, TransferLink[]> = {};
  for (const ride of rides) {
    const at = rows.map(({ booking }) => booking.kind === 'boarding_pass' && !cancelled(booking) && code(booking.item.destination) === ride.airport).lastIndexOf(true);
    if (at < 0) top.push(ride);
    else (after[at] ??= []).push(ride);
  }
  return { top, after };
}
```

- [ ] **Step 4: Run the test to make sure it passes**

Run: `npx jest __tests__/utils/airportTransfer.test.ts --watchAll=false && npx tsc --noEmit`

Expected: 26 passed; no type errors.

- [ ] **Step 5: Commit**

```bash
git add utils/airportTransfer.ts __tests__/utils/airportTransfer.test.ts
git commit -m "feat(trips): which arrivals get a ride from the airport

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 4: The row on the trip page

**Files:**
- Create: `components/trip/TransferRow.tsx`
- Modify: `components/trip/DayTimeline.tsx`, `app/trip/[id].tsx`

**Interfaces:**
- Consumes: `transferLinks`, `transferPlace`, `TransferLink` (Task 3); `PARTNER_TEMPLATES.welcomePickups` (Task 1).
- Produces: `TransferRow({ url })`; `DayTimeline` takes `transfers?: TransferLink[]`.

This project has no component tests, so this task is checked by the type checker here and by eye in Task 5.

- [ ] **Step 1: The row**

`components/trip/TransferRow.tsx`:

```tsx
import React, { useCallback } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { Taxi } from 'phosphor-react-native';
import { activityIcon } from '@/constants/icons';
import { Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';
import { useTheme } from '@/hooks/useTheme';

/** A ride from the airport on the day you land (utils/airportTransfer; spec 2026-12-23). */
export function TransferRow({ url }: { url: string }) {
  const { colors } = useTheme();
  const open = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    WebBrowser.openBrowserAsync(url);
  }, [url]);
  return (
    <TouchableOpacity style={styles.row} onPress={open} accessibilityRole="link">
      <Taxi size={16} color={activityIcon('transport').color} weight="duotone" />
      <Text style={[styles.text, { color: colors.text.secondary }]}>Book a ride from the airport · Welcome Pickups</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing['2'], minHeight: 44 },
  text: { flexShrink: 1, fontSize: FontSize.sm, fontWeight: FontWeight.medium },
});
```

- [ ] **Step 2: Place it in the day, and pass the rides in**

`components/trip/DayTimeline.tsx`:

```diff
@@ -16,6 +16,8 @@ import { Spacing } from '@/constants/spacing';
 import { FontSize, FontWeight } from '@/constants/typography';
 import { TripDay, TripActivity } from '@/types';
 import { BookedRow } from '@/components/trip/BookedRow';
+import { TransferRow } from '@/components/trip/TransferRow';
+import { transferPlace, type TransferLink } from '@/utils/airportTransfer';
 import { bookingLines, bookingMatchesStop, type DayBooking, type TripBooking } from '@/utils/bookingDays';
 import { ActivityItem } from './ActivityItem';
 
@@ -49,6 +51,8 @@ interface DayTimelineProps {
   /** Wallet bookings on this day (utils/bookingDays bookingsByDay): yours plus what other members share with the trip. */
   dayBookings?: DayBooking[];
   onBookingPress?: (booking: TripBooking) => void;
+  /** Rides from the airport on this day (utils/airportTransfer transferLinks). */
+  transfers?: TransferLink[];
 }
 
 function formatDayHeader(dayNumber: number, date: Timestamp | null): string {
@@ -80,6 +84,7 @@ export function DayTimeline({
   editable = false,
   dayBookings,
   onBookingPress,
+  transfers,
 }: DayTimelineProps) {
   const { colors } = useTheme();
   const handleEditActivity = useCallback(
@@ -121,6 +126,8 @@ export function DayTimeline({
     });
     return { bookedByStop: byStop, bookedTimeByStop: timeByStop, bookedRows: rows };
   }, [dayBookings, sorted]);
+  // Each ride sits under the flight it's for, or at the top when that flight has no row here (it left the day before).
+  const rides = useMemo(() => transferPlace(transfers ?? [], bookedRows), [transfers, bookedRows]);
   const hasActivities = sorted.length > 0;
   const hasNotes = Boolean(day.notes);
   const canDrag = editable && !!onReorderActivities && sorted.length > 1;
@@ -240,10 +247,14 @@ export function DayTimeline({
       </View>
 
       {/* ── Your bookings this day (private to you) ── */}
-      {bookedRows.length > 0 && (
+      {(bookedRows.length > 0 || rides.top.length > 0) && (
         <View style={styles.bookedBlock}>
-          {bookedRows.map((entry) => (
-            <BookedRow key={`${entry.booking.kind}_${entry.booking.item.id}-${entry.role}`} entry={entry} onPress={onBookingPress} />
+          {rides.top.map((ride) => <TransferRow key={ride.airport} url={ride.url} />)}
+          {bookedRows.map((entry, i) => (
+            <React.Fragment key={`${entry.booking.kind}_${entry.booking.item.id}-${entry.role}`}>
+              <BookedRow entry={entry} onPress={onBookingPress} />
+              {rides.after[i]?.map((ride) => <TransferRow key={ride.airport} url={ride.url} />)}
+            </React.Fragment>
           ))}
         </View>
       )}
```

`app/trip/[id].tsx`:

```diff
@@ -42,6 +42,7 @@ import { useAiConsentGate } from '@/components/ai/useAiConsentGate';
 import { TripBookingsSheet } from '@/components/trip/TripBookingsSheet';
 import { useTripBookings } from '@/hooks/useTripBookings';
 import { bookingsByDay, type TripBooking } from '@/utils/bookingDays';
+import { transferLinks } from '@/utils/airportTransfer';
 import { bookingRoute } from '@/utils/sharedBookings';
 import { canShareTrip } from '@/utils/tripShare';
 import { TripMapView } from '@/components/trip/TripMapView';
@@ -1289,11 +1290,16 @@ export default function TripDetailScreen() {
                     highlightActivityId={highlightActivityId}
                     currentActivityId={currentActivityId}
                     dayBookings={bookingsOnDays[day.id]}
+                    transfers={rides.filter((r) => r.dayId === day.id)}
                     onBookingPress={openBooking}
                   />
                 </AnimatedDaySection>
   );
-  const bookingsOnDays = bookingsByDay(sortedDays.map((d) => ({ id: d.id, date: d.date?.toDate() ?? null })), tripBookings);
+  const datedDays = sortedDays.map((d) => ({ id: d.id, date: d.date?.toDate() ?? null }));
+  const bookingsOnDays = bookingsByDay(datedDays, tripBookings);
+  const rides = canEditItinerary
+    ? transferLinks(datedDays, [trip.destination, ...(trip.additionalDestinations ?? [])], tripBookings, tourToday, PARTNER_TEMPLATES.welcomePickups)
+    : [];
   const hasDescription = Boolean(trip.description?.trim());
   const dayCount = sortedDays.length;
   const eyebrow = `${formatDateRange(trip.startDate, trip.endDate).toUpperCase()}${
```

- [ ] **Step 3: Check types and the trip page's tests**

Run: `npx tsc --noEmit && npx jest --watchAll=false`

Expected: no type errors; every suite passes.

- [ ] **Step 4: Commit**

```bash
git add components/trip/TransferRow.tsx components/trip/DayTimeline.tsx 'app/trip/[id].tsx'
git commit -m "feat(trips): book a ride from the airport on arrival days

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

### Task 5: Privacy text, a look, and the notes

**Files:**
- Modify: `hosting/privacy.html:129`, `CLAUDE.md` (a bullet after "**Golden hour and jet lag**")

**Interfaces:**
- Consumes: Tasks 1–4.
- Produces: nothing new.

- [ ] **Step 1: Name the new partner in the privacy policy**

In the "Booking links" paragraph, the first sentence becomes:

```html
Buttons such as &ldquo;Book on Booking.com&rdquo;, &ldquo;Find tickets &amp; tours&rdquo; (GetYourGuide or Viator), &ldquo;Find trains &amp; buses&rdquo; (Trip.com or 12Go), &ldquo;Get an eSIM&rdquo; (Airalo) and &ldquo;Book a ride from the airport&rdquo; (Welcome Pickups) open the partner&rsquo;s own website, with the place or country filled in.
```

Don't deploy: Hosting goes out once, with the owner's OK, after all three features.

- [ ] **Step 2: Run everything**

Run: `npx jest --watchAll=false && npx tsc --noEmit && npm run lint`

Expected: every suite passes, no type errors, 0 lint errors.

- [ ] **Step 3: Look at it on a simulator, in dark and light**

An existing EAS development build runs it, since nothing here is native: build `b5e5e1f6-2669-4238-ad01-6a44bf4f1b07` (1.2.3, expires 2027-03-23). No new build is needed. Install it on **one** simulator, and start Metro with `npx expo start --dev-client`. If the app isn't signed in, the owner signs in.

Check:
- a trip with a flight to a covered airport: the row sits right under the flight, and opens that city's page;
- an overnight flight: the row is at the top of the next day's booked block, on a day with no other bookings;
- a rental car that day: no row;
- a trip you can see but aren't on: no row.

Shut down the simulator, Metro and idb afterwards.

- [ ] **Step 4: Run the supernova-design checklist**

Report every line of the pre-ship checklist in `.claude/skills/supernova-design/SKILL.md`, saying which lines don't apply. Fix what fails.

- [ ] **Step 5: Add to CLAUDE.md, right after the "**Golden hour and jet lag**" bullet**

```markdown
- **Airport transfers** (spec `docs/superpowers/specs/2026-12-23-airport-transfers-design.md`; free, no server) — "Book a ride from the airport · Welcome Pickups" (`components/trip/TransferRow`, placed by `DayTimeline`) on the day a member's flight lands at a trip city's airport. Pure `utils/airportTransfer.ts`: arrival day on the arrival airport's clock, no connections (another flight out within 8 h), airport ≤ 100 km from a trip city, no row the day a rental car starts, one row per airport and day; `transferPlace` puts it after the flight or at the top of the day. Airports come from the generated `data/transferCities.ts` (671; `scripts/build-transfer-cities.mjs` from `scripts/data/welcome-pickups-cities.txt`, read from their site 2026-12-23 — it refuses bulk requests — plus mwgg/Airports and GeoNames; hand additions and removals are in the script). A listed airport means the city has a page, not proof every airport near it is covered. Tag: `EXPO_PUBLIC_WELCOMEPICKUPS_LINK_TEMPLATE` (Travelpayouts); links work without it
```

- [ ] **Step 6: Commit**

```bash
git add hosting/privacy.html CLAUDE.md
git commit -m "docs: airport transfers in the privacy policy and CLAUDE.md

Co-Authored-By: Claude Code <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_01GW6nHj9fLvq4aTve1m9fqj"
```

---

## Self-review notes

- **Spec coverage:**

  | Spec item | Task |
  |---|---|
  | The affiliate template fix | 1 |
  | The airport table, hand additions and removals | 2 |
  | Arrival day, connections, distance, rental car, cancelled flights | 3 |
  | One row per airport and day; where it goes | 3 (rule), 4 (screen) |
  | The row's look, members only | 4 |
  | Privacy policy | 5 |
  | Joining Welcome Pickups in Travelpayouts; the template in EAS | the owner, before the final 1.2.4 build |
- **Ruling (plan-level): the code here was built and tested in a scratch copy first,** task by task, with each test seen failing before its code and passing after. It hasn't been seen on a phone; Task 5 does that.
- **Ruling (plan-level): the affiliate fix ships as part of this plan,** not separately.
  - Why: the new link needs it, and it only reaches phones in a new build, which 1.2.4 already is.
  - Cost if wrong: if this feature were dropped, Task 1 still stands alone and should be kept.
