# Golden hour and jet lag

**Status:** approved by the owner 2026-12-23. Ships in 1.2.4. Wording brought in line with the tested prototype the same day.

## Why

Two things travelers look up for every trip, and neither needs a server: when the light is good, and how to handle the time difference. Both are worked out on the phone, so they are free, work offline and cost nothing to run.

## What the traveler gets

1. **Golden hour on each trip day.** Under the day's heading, by the weather and holiday lines: "Golden hour 4:14 PM · Sunset 4:53 PM" (Kyoto, December 28). The same line is on Home's Today card.
2. **A jet lag card in Before you go**, when the time difference is 3 hours or more and the trip is 3 days or longer: what to do on the nights before leaving, on arrival, and when to get or avoid daylight on the first three full days.

## Rules

### Shared rules

- Free. No server, no notifications, no AI, no location permission. Nothing is sent anywhere.
- Nothing about medication or supplements, melatonin included.
- Times are on the **city's own clock**, shown in the app's existing format (`en-US`, "4:14 PM").
- If anything needed is missing (dates, a city's position, a time zone the phone knows), show nothing. Never guess.

### A city's time zone

`cityTimeZone(countryCode, lat, lng)` in `utils/cityTimeZone.ts` returns a zone name or null:

1. China → `Asia/Shanghai`.
2. A country with one zone → that zone.
3. Otherwise ask `@photostructure/tz-lookup` (CC0, plain JS, 73 KB). Use its answer if its UTC offsets in January and July match one of the country's zones.
4. If they don't match, use the country's zone whose reference city is nearest.
5. No country code, or a country not in the table → tz-lookup's answer.

The country table is `data/countryZones.ts`, **generated** by `scripts/build-country-zones.mjs` from the system's `zone.tab` (418 zones, about 15 KB). Measured on GeoNames' 34,306 cities over 15,000 people, this gets 126 wrong (0.22% of the population), against 224 for tz-lookup alone.

An older phone may not know a newer zone name, or the reverse (`Europe/Kyiv` and `Europe/Kiev`). The helper tests the name with `Intl.DateTimeFormat` inside a try, tries the alias from a short list, and otherwise returns null.

`offsetMinutes` in `utils/airportTime.ts` is exported and reused for offsets.

### Golden hour (`utils/sunTimes.ts`, pure)

- `sunTimes(date, lat, lng, zone)` uses NOAA's solar position formulas. Sunrise and sunset are when the sun's centre is 0.833° below the horizon. **Evening golden hour starts when the sun is 6° up and ends at sunset.** A prototype gave the same times as MET Norway, within one minute, for sunrise and sunset in Lisbon, Kyoto, Auckland, Honolulu, Reykjavik, New York and Kiritimati (14 comparisons, all in the tests; the 6° time has no outside source to compare with).
- Only the evening is shown. Morning golden hour would double the line for something few people get up for.

| The day | Line |
|---|---|
| Ordinary | Golden hour 4:14 PM · Sunset 4:53 PM |
| Sun rises but never reaches 6° (Reykjavik, December) | Low golden light all day · Sunset 3:36 PM |
| Sun drops below 6° but never sets | Golden hour 10:35 PM · The sun doesn't set |
| Sun never drops below 6° | The sun doesn't set |
| Sun never rises (Tromsø, December) | The sun doesn't rise |

- A sunset after midnight belongs to the evening before it and is shown as printed (Reykjavik in June: "Sunset 12:04 AM").
- **Which days:** days with a date, from today on, in the city's zone. Past days don't show it.
- **Who:** everyone who can see the day, like the holiday line.
- **Which city:** the day's `destinationIndex` city, the same lookup the weather badge uses.

`components/ui/GoldenHourLine.tsx` follows `HolidayLine`: 14pt duotone `SunHorizon` icon, `FontSize.sm`, secondary text, nothing when there is nothing to show. On the trip page it joins DayTimeline's `notice`; on Home it goes after the holiday line.

### Jet lag (`utils/jetLag.ts`, pure)

**When the card shows:** the viewer is a member; the trip has dates and spans 3 or more calendar days; the difference is at least 3 hours; and today is no later than the trip's fourth day.

**From and to.** The destination is the trip's **first** city. Home is the first of these that exists:

1. The origin airport's zone of the viewer's **own** earliest flight linked to the trip, if it leaves on or before the trip's first day. (A later flight, such as Kyoto to Bangkok mid-trip, says nothing about home.) Other members' flights don't count, since they may leave from elsewhere.
2. Until two days before the trip, the phone's own zone, which is remembered for this trip on this phone (`jetLagHome:{tripId}`, AsyncStorage) and replaces one remembered earlier. Someone who opens their next trip while still away on this one would otherwise keep the wrong home for good.
3. From the day before, the remembered zone. The phone changes zone on landing, so without this the card would vanish exactly when it's needed, and a layover must not replace home.
4. With nothing remembered, the phone's own zone the day before, which is then remembered; never once the trip has started.

The difference is taken at noon UTC on the trip's first day, so daylight saving is right, and brought into −12 to +12 hours. Los Angeles to Tokyo is 7 hours **west**, not 17 east. That shorter way round decides the advice; the card's title still states what the clocks show ("17 hours ahead").

**Direction.** West: the body clock moves later. East up to 9.5 hours: earlier. East beyond 9.5: **later**. The clock moves about 1 hour a day earlier but 1.5 hours a day later, so past that point going the long way round is quicker.

**The daylight windows** come from the body clock's low point: about 4 AM home time for someone who sleeps 11 PM to 7 AM. Light in the hours after it moves the clock earlier; light in the hours before moves it later. On the destination's clock the low point is at `4 + difference` on the **first full day** (the day after the trip's first day), then moves 1 hour earlier or 1.5 hours later each day until it reaches 4 AM. All times wrap around midnight. Counting from the first full day rather than the arrival day is deliberately cautious: it assumes no adjustment on the way.

| Direction | Get daylight | Avoid bright light |
|---|---|---|
| Earlier | low + 2 h to low + 7 h | the 5 h before, up to low + 2 h |
| Later | low − 9 h to low − 2 h | low to low + 6 h |

- Each window is cut to that day's daylight at the destination (`sunTimes`) and to waking hours (7 AM – 11 PM), then rounded to the half hour. When a window wraps past midnight and leaves two parts, the longer one is used. A "get" window under 1 hour, or an "avoid" window under 3 hours, isn't shown.
- When the low point has reached 4 AM, or neither window remains, the day reads "Get outside in daylight whenever you like." If only an "avoid" window remains, the day shows that line alone.
- A day on which the sun doesn't rise is left out.
- Only days that are on the trip are listed, so a 3-day trip shows two full days.
- The windows assume the traveler did **not** move their sleep before leaving. If they did, the "get" windows still push the clock the right way; assuming the opposite could push it the wrong way.

These rules match the published examples: 3 hours east gives morning light, 6 hours east gives afternoon light with mornings avoided, 9 hours east moves both later.

**The card**, above the country sections:

- Eyebrow `JET LAG`; title "Kyoto is 9 hours ahead" (or "behind"; half hours as "10½ hours"), by the clocks.
- **Before you leave:** "For 3 nights, go to bed an hour earlier each night." Later instead of earlier when the clock moves later. With fewer than 3 nights left it counts those; one night reads "Tonight, go to bed an hour earlier." Hidden once the trip has started.
- **The day you arrive:** "Stay up until about 10 PM. If you nap, keep it under 30 minutes."
- **First, second and third full day:** "Get daylight 3 PM – 5 PM. Before that, from 10 AM, wear sunglasses or stay in." (Kyoto in December, 9 hours ahead, first full day.) The avoid line comes after the daylight one when that is the order of the day. Days are named, not dated, because an overnight flight's arrival date isn't always known.
- Footer: "Based on sleeping 11 PM to 7 AM. General guidance, not medical advice. Don't drive when you're sleepy."

**Opening it.** The Before you go chip now shows when there's an international country **or** a jet lag card, so New York to Hawaii gets it too. A domestic trip opens the sheet with only this card. Home's eSIM line is unchanged.

## Privacy

Everything is computed on the phone. The remembered home zone stays on the phone. No privacy policy change.

## Tests

- `sunTimes`: MET Norway's published times for the cities above, within 2 minutes, in December and June; the four polar cases; the date line (Kiritimati); a sunset after midnight.
- `cityTimeZone`: a city per rule, Xinjiang, Arizona, a border city, a missing country code, an unknown zone name.
- `jetLag`: +3, +5, +6, +9, +9.5, +10.5, +12, −3, −8 and −11 hours; Los Angeles to Tokyo; a daylight saving change; each home-zone source; each reason to show nothing.
- The Before you go chip for a domestic trip with and without jet lag.

## Left out

Morning golden hour; photo spots; a personal bedtime setting; the flight home; jet lag between cities on one trip; reminders.

## Sources

[CDC Yellow Book, Jet Lag Disorder](https://www.cdc.gov/yellow-book/hcp/travel-air-sea/jet-lag-disorder.html) (rates, sleep shift before travel, short naps, short trips) · [PMC6684967](https://pmc.ncbi.nlm.nih.gov/articles/PMC6684967/) (low point, light timing by number of zones). The 9.5-hour cutoff is our own arithmetic from the CDC's two rates; neither source states one.
