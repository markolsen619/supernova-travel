# Referral program: give a month, get a month

**Status:** design approved in conversation (2026-12-22); spec for review.

## Why

This is the last pre-marketing item (crash reporting, the funnel and the first-five-minutes pass are done). Every member gets a personal link. A friend who joins gets a month of Pro. When that friend saves their first trip, the person who shared gets a month too.

The funnel shows that about half of new sign-ups never make a trip. Rewarding on a friend's **first trip** pays for real, active users, not sign-ups.

**Owner's choices (2026-12-22):**
- **Reward:** free users earn a month of Pro. Paying and lifetime members, for whom free Pro time changes nothing, get a visible thank-you instead: the **Supernova Ambassador** badge and a count of friends who joined.
- **Trigger:** the friend saves their first trip. The friend's own month comes when they join through the link.
- **Link format:** `supernovatravel.xyz/r/{code}`. The friend's month shows who it's from ("A month of Pro, from Mark").

## Experience

### Sharing: the Invite friends screen

The new `app/invite.tsx` is reachable from:
- Settings (a new row, "Invite friends");
- your own Profile (a row beside Wallet / the plan pill);
- **once**, a card right after the first trip is saved: "Love it? Invite a friend · you both get a month of Pro".
  - Shown on the trip page through `openCreatedTrip`'s existing moment, after the notifications intro if that shows. Dismissal is remembered on the phone (`referralCardShown:{uid}`).

**The screen shows:**
- **The pitch:** "Give a month, get a month". A friend who joins with your link gets a month of Pro, and when they plan their first trip, you get one too.
- **Your link and two actions:** **Share invite** (the system share sheet; the primary action) and Copy.
- **The share message:** "I plan my trips with Supernova. Join with my link and get a month of Pro free: {url}".
- **The counter:**
  - free members: "3 friends joined · 2 free months earned";
  - paying and lifetime members: "3 friends joined · Supernova Ambassador";
  - anyone at the yearly cap also sees "You've earned the most free months for this year. Friends still count toward your total."
- **An empty state** (icon, title, description, action) before anyone joins: "No friends yet · Your first invite is one tap away".

### The friend

1. **The link page.** It reads "Mark invited you to Supernova · Join and get a month of Pro free", with the official App Store and Google Play badges.
   - **Android:** the Play link carries `referrer=ref%3D{code}`.
   - **iPhone:** "Download on the App Store" copies the link first, as the trip-invite page does.
   - **Unknown code:** a generic page.
2. **Sign-up.** After sign-up, the claim runs once. The code can come from:
   - a link opened in the app (stored while signed out, like `pendingInvite`);
   - the Play install referrer;
   - or, for an account under 24 hours old with nothing waiting, the clipboard read once through the existing `inviteFromClipboardOnce` mechanism (iOS shows its paste prompt).
3. **Success.** The app shows "A month of Pro, from Mark" (the existing `pro-gift` screen with a referral variant), and the tier refreshes as the Android gift does.

### The sharer

When the friend saves their first trip:
- **Free sharer:** 30 more days of promotional Pro, added after any free time they already have. Notification: "Jamie made their first trip. You earned a month of Pro."
- **Paying or lifetime sharer:** `users/{uid}.ambassador = true` (badge) and the same notification, ending "Thanks for spreading the word".

## Mechanics

### Data

| Path | Access | Contents |
|---|---|---|
| `referralCodes/{code}` | server only | `{ uid, createdAt }`. Code = 8 characters from `a-z2-9` (no 0/1/l/o); never changes |
| `users/{uid}/private/referral` | owner read; server write | `{ code, joined, earnedMonths, earnedThisYear: { year, count } }` |
| `referrals/{friendUid}` | server only | `{ referrerUid, code, joinedAt, firstTripAt, rewardedAt, reward: 'month' \| 'ambassador' \| 'capped' \| null }` |
| `users/{uid}.ambassador` | server write; everyone can read (profile badge) | `true` once earned |

**Rules:** all of the above deny client writes. `users/{uid}.ambassador` is added to the fields clients may not set on their own profile, like `tier`.

### Callables and triggers

**Pure rules** in `functions/src/referrals.ts`, unit-tested:
- `newReferralCode(random)`;
- `canClaim({ accountAgeMs, alreadyClaimed, selfUid, referrerUid, blocked })`;
- `rewardFor({ referrerTier, earnedThisYear, year, nowYear })` → `'month' | 'ambassador' | 'capped'`;
- `stackedEndMs(currentPromoEndMs | null, nowMs)` → max(current, now) + 30 days;
- `inviterFirstName`.

**Wiring** in `functions/src/referralFunctions.ts`:
- **`getReferralCode()`:** creates the code on first call, in a transaction, retrying on a collision. Returns `{ code, url, joined, earnedMonths, earnedThisYear, ambassador }`.
- **`claimReferral({ code })`:**
  - **Accepted only if:** signed in; the account is < 7 days old (Firebase Auth creation time); the account has no `referrals/{uid}` yet; it isn't the inviter's own code; there's no block either way.
  - **In one transaction:** it writes `referrals/{uid}` and increments the inviter's `joined`.
  - **Then:** it grants the friend 30 days of promotional Pro (RevenueCat `POST /v1/subscribers/{uid}/entitlements/supernova_pro/promotional` with `end_time_ms`, as `claimAndroidGift` does). It skips the grant when the friend already has Pro.
  - **Answers:** `{ status: 'granted' | 'already' | 'has_pro' | 'not_new' | 'invalid', inviterFirstName?, endsAtMs? }`.
  - **If the grant fails:** the referral record still stands. The month is retried the next time the app calls (the call is idempotent and returns `granted` once it succeeds).
  - **Callable setting:** `invoker: 'public'`.
- **The reward:** `onTripCreatedFunnel` (from the funnel work) also calls `rewardReferrer(authorUid)`. This reads `referrals/{authorUid}`, and if it isn't rewarded yet, a transaction sets `firstTripAt` and `rewardedAt` and decides the reward:
  - **`month`:** reads the inviter's current promotional end (RevenueCat `GET /v1/subscribers/{uid}`), grants `stackedEndMs`, and increments `earnedMonths` and `earnedThisYear`.
  - **`ambassador`:** sets `users/{inviter}.ambassador = true`.
  - **`capped`:** counts the friend, with no month.

  Then `notifyUser(inviter, referral_reward)`.
- **The link page:** `referralPage` (onRequest), with Hosting rewriting `/r/**` to it. It's HTML-escaped, uses `s-maxage=300`, and shows only the inviter's first name.

### Caps

- **Free months:** at most **6 per calendar year** per sharer (`earnedThisYear`). Beyond that the reward is `capped`: the friend still counts toward `joined` and the badge.
- **The friend's month:** once per account, and only for accounts under 7 days old.

### The app

- **New pieces:**
  - `app/invite.tsx` and `hooks/useReferral.ts` (calls `getReferralCode`);
  - `components/referral/InviteFriendsCard.tsx` (the after-first-trip card);
  - `services/referral.ts`: `claimPendingReferral()`, reusing the `pendingInvite`, install-referrer and clipboard pieces, with a `ref=` prefix to tell referrals from trip invites;
  - `utils/referral.ts`: parsing `/r/{code}` and `ref=` referrers, the counter copy, `shouldShowReferralCard`.
- **The `/r/{code}` route:** `app/r/[code].tsx` stores the code and hands over to sign-up or Home. Android App Link and iOS associated-domain entries are added for `/r/`, as for `/join/`.
- **The claim's trigger:** a tabs-layout hook, `useReferralClaim`, after the trip-invite claim. It runs once per account (`referralChecked:{uid}`).
- **The badge:** a small Phosphor `Medal` icon plus "Ambassador" beside the name on profiles where `ambassador` is true.
- **Notifications:** type `referral_reward` routes to `/invite`, in `utils/notificationRoute.ts` and `functions/src/pushData.ts`.

### Funnel

`stampFunnel(friendUid, { referredAt })` on a successful claim. `FunnelDoc` gains `referredAt`, and the report gets a "referred" count per cohort.

### Account deletion

`deleteAccount` removes `referralCodes/{code}`, `users/{uid}/private/referral` (already under `users/{uid}`), and `referrals/{uid}`. Rewards other people already got stay.

## Privacy

- **What each side sees:** the friend sees the inviter's first name; the inviter sees the friend's first name in the notification.
- **Not shared:** no emails or contact lists. Nothing is shared outside Supernova and RevenueCat (which already holds subscriptions).
- **Privacy policy:** "If you join through a friend's invite link, we record who invited you so we can give you both your free month; each of you sees only the other's first name."

## Testing

**Pure tests:**
- the code alphabet and length;
- `canClaim` (every refusal);
- `rewardFor` (free / pro / lifetime / cap / new year resets the count);
- `stackedEndMs` (no current promo, an active one, an expired one);
- link and referrer parsing (`ref=` vs trip-invite tokens);
- the counter copy;
- `shouldShowReferralCard`;
- funnel `referredAt` first-write-wins.

**On a real account:** a test account opens the owner's link, signs up, and gets the month. It saves a trip, and the owner gets the notification and either a month (if free) or the badge.

## Release

1. **Server:** `getReferralCode`, `claimReferral`, `referralPage`, `onTripCreatedFunnel`, `deleteAccount`, Firestore rules, and Hosting (the `/r/**` rewrite plus the privacy policy). Deployed on the owner's OK; then check `claimReferral` answers publicly.
2. **App:** ships in the **1.2.4** store build (`app.json` → 1.2.4). The Android intent filter and iOS associated domains change, so it needs a store build. AASA: add `/r/*` alongside `/join/*` once most iPhones run 1.2.4.
