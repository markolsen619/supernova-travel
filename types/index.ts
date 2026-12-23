import { Timestamp } from 'firebase/firestore';
import type { PlaceViewportBounds } from '@/services/places/googlePlaces';

export type Tier = 'free' | 'pro' | 'business';
export type ThemeMode = 'dark' | 'light' | 'system';

export interface UserProfile {
  uid: string;
  /** The person's real name (e.g. "Mark Olsen") — distinct from `username`,
   * their unique @handle. Firestore field is `fullName`; older docs may only
   * have the legacy `displayName` field, so every read site that builds a
   * UserProfile applies a `fullName ?? displayName` fallback at the source
   * (see app/_layout.tsx, hooks/useUserProfile.ts, hooks/useExplore.ts,
   * hooks/useSearch.ts) — this type itself only ever carries the clean
   * `fullName`, so nothing downstream needs to know the legacy name exists. */
  fullName: string;
  username: string;
  avatarUrl: string | null;
  bio: string;
  location: string;
  followersCount: number;
  followingCount: number;
  tripsCount: number;
  tier: Tier;
  createdAt: string;
  /** settings.privacy 'private' = a private account (utils/privacy). Absent on profiles built before it. */
  settings?: { privacy?: 'public' | 'private'; showOnGlobe?: boolean };
  /** Server-set when a paying member's invited friend made a first trip (referral program, functions/src/referralFunctions.ts). */
  ambassador?: boolean;
  /** Set (client-writable, like every UserProfile field except `tier`) when
   * the Messages tab in app/notifications.tsx gains focus — the coarse
   * signal behind the heart icon's badge dot for new DMs. Per-thread read
   * state lives separately in dmThreads/{id}/reads/{uid}. */
  lastMessagesSeenAt: Timestamp | null;
}

export type PostMediaType = 'photo' | 'video' | 'trip';

export interface Post {
  id: string;
  /** Set by functions/src/onReportCreated.ts once enough people report it. Hidden from everyone. */
  moderationHidden?: boolean;
  authorUid: string;
  authorDisplayName: string;
  authorUsername: string;
  authorAvatarUrl: string | null;
  caption: string;
  mediaType: PostMediaType;
  mediaUrl: string;
  mediaUrls: string[];
  thumbnailUrl: string | null;
  /** Video posts only (utils/videoPost): seconds, and width / height of the upright frame. */
  durationSec?: number;
  aspect?: number;
  placeName: string | null;
  placeId: string | null;
  lat: number | null;
  lng: number | null;
  tripId: string | null;
  tripTitle: string | null;
  tripDestination: string | null;
  tripDateRange: string | null;
  likesCount: number;
  commentsCount: number;
  tags: string[];
  createdAt: Timestamp;
}

export interface Comment {
  id: string;
  /** Set by functions/src/onReportCreated.ts once enough people report it. Hidden from everyone. */
  moderationHidden?: boolean;
  authorUid: string;
  authorDisplayName: string;
  authorAvatarUrl: string | null;
  text: string;
  createdAt: Timestamp;
  /** Set when this comment answers another (utils/commentThreads). One level of
   *  threading: rootId is the top-level comment the thread hangs under. */
  replyTo?: CommentReplyTo | null;
  /** Kept by the like transaction; absent on comments from before comment likes. */
  likesCount?: number;
}

export interface CommentReplyTo {
  commentId: string;
  rootId: string;
  authorUid: string;
  authorName: string;
}

export type TripStatus = 'planning' | 'active' | 'completed';
export type TripVisibility = 'public' | 'followers' | 'private';

export interface Destination {
  name: string;
  placeId: string | null;
  lat: number | null;
  lng: number | null;
  countryCode: string | null;
  /** Bounding box used to constrain stop grounding to this city. Resolved once
   *  and persisted; null until then, and for trips created before this field. */
  bounds: PlaceViewportBounds | null;
  /** Nights in this city (utils/tripRoute.ts). Unset on trips saved before 1.0.4 — derived from their days then. */
  nights?: number | null;
}

export interface Trip {
  id: string;
  /** "Photo: Name" for a Places cover (functions/src/coverRefresh.ts). */
  coverCredit?: string | null;
  /** "Make it yours" (utils/tripCopy.ts): the trip this one was copied from, for the credit line. */
  copiedFrom?: { tripId: string; authorUid: string; authorName: string };
  /** Written only by the Admin SDK seed for the "Supernova" editorial account; rules forbid clients setting it. */
  isEditorial?: boolean;
  /** Catalog slugs this public trip falls in (tagTripDestinations). */
  destinationKeys?: string[];
  /** Set by functions/src/onReportCreated.ts once enough people report it. Hidden from everyone. */
  moderationHidden?: boolean;
  /** Server-set once the trip has 3+ stops (functions/src/tripItinerary.ts). Feed, Explore and destination pages show only these. */
  hasItinerary?: boolean;
  authorUid: string;
  title: string;
  description: string;
  coverImageUrl: string | null;
  destination: Destination;
  /**
   * The area a multi-stop trip covers ("Baja California Sur", "Central
   * Europe"), shown in place of the first stop's name — see tripPlaceLabel().
   * Absent until resolved (useTripCoverResolver, or Gemini for AI trips); an
   * empty string means it was looked up and nothing fit. Unused on
   * single-destination trips.
   */
  regionName?: string | null;
  /** Additional stops beyond the primary destination, in visit order. Empty
   * for single-destination trips (the overwhelming majority). Capped at 9
   * (10 total including the primary) — see DestinationListEditor. Every
   * existing single-destination consumer (cover photo, map, packing
   * templates, Algolia sync, TripCard) intentionally reads only
   * `destination` and ignores this field — see the Phase 1 spec's "out of
   * scope" list. */
  additionalDestinations: Destination[];
  startDate: Timestamp | null;
  endDate: Timestamp | null;
  visibility: TripVisibility;
  /** uids of accepted trip invitees — see TripInvite. Only ever written by
   * the `respondToTripInvite` Cloud Function (arrayUnion on accept), never
   * directly by the client. Firestore rules already gate every trip
   * subcollection's read/write on membership here, so accepting an invite
   * is what grants access to the itinerary, budget, and packing list alike. */
  collaborators: string[];
  isAiGenerated: boolean;
  status: TripStatus;
  tags: string[];
  /** How the trip was planned (AI trips; seeded trips backfilled 2026-10-17). Shown as the card label. */
  travelStyles?: string[];
  likesCount: number;
  savesCount: number;
  createdAt: Timestamp;
  updatedAt: Timestamp;
}

export interface Follow {
  followerUid: string;
  followeeUid: string;
  createdAt: Timestamp;
}

// ── Trip invites & notifications ────────────────────────────────────────────

export type TripInviteStatus = 'pending' | 'accepted' | 'declined';

/** `trips/{tripId}/invites/{inviteeUid}` — doc ID is the invitee's own uid,
 * so a re-invite structurally overwrites rather than duplicating. Written
 * only by the `inviteToTrip`/`respondToTripInvite` Cloud Functions (Admin
 * SDK) — accepting mutates the parent trip's `collaborators[]`, which a
 * client-side rule can't safely allow a non-collaborator to do themselves. */
export interface TripInvite {
  id: string; // == inviteeUid
  inviterUid: string;
  status: TripInviteStatus;
  createdAt: Timestamp;
  respondedAt: Timestamp | null;
}

/** `users/{uid}/notifications/{autoId}` — discriminated union so future
 * notification types (likes, comments, follows) slot in without a
 * migration. Written only by Cloud Functions (Admin SDK); see
 * firestore.rules `notifications` write: false. */
export interface TripInviteNotification {
  id: string;
  type: 'trip_invite';
  tripId: string;
  tripTitle: string;
  inviterUid: string;
  inviterName: string;
  inviterAvatarUrl: string | null;
  read: boolean;
  createdAt: Timestamp;
}

export interface TripInviteAcceptedNotification {
  id: string;
  type: 'trip_invite_accepted';
  tripId: string;
  tripTitle: string;
  accepterUid: string;
  accepterName: string;
  accepterAvatarUrl: string | null;
  read: boolean;
  createdAt: Timestamp;
}

export interface PostLikeNotification {
  id: string;
  type: 'post_like';
  postId: string;
  postCoverUrl: string | null;
  likerUid: string;
  likerName: string;
  likerAvatarUrl: string | null;
  read: boolean;
  createdAt: Timestamp;
}

export interface PostCommentNotification {
  id: string;
  type: 'post_comment';
  postId: string;
  postCoverUrl: string | null;
  commentText: string;
  commenterUid: string;
  commenterName: string;
  commenterAvatarUrl: string | null;
  read: boolean;
  createdAt: Timestamp;
}

/** Someone replied to your comment (functions/src/postEvents.ts onCommentCreated). */
export interface CommentReplyNotification extends Omit<PostCommentNotification, 'type'> {
  type: 'comment_reply';
  commentId: string;
}

/** Someone liked your comment (functions/src/commentEvents.ts). */
export interface CommentLikeNotification {
  id: string;
  type: 'comment_like';
  postId: string;
  commentId: string;
  commentText: string;
  likerUid: string;
  likerName: string;
  likerAvatarUrl: string | null;
  read: boolean;
  createdAt: Timestamp;
}

/** Someone asked to follow your private account (functions/src/privacyFunctions.ts). Answered in-app. */
export interface FollowRequestNotification {
  id: string;
  type: 'follow_request';
  profileUid: string;
  requesterName: string;
  requesterAvatarUrl: string | null;
  read: boolean;
  createdAt: Timestamp;
}

/** A private account accepted your follow request. */
export interface FollowAcceptedNotification {
  id: string;
  type: 'follow_accepted';
  profileUid: string;
  accepterName: string;
  accepterAvatarUrl: string | null;
  read: boolean;
  createdAt: Timestamp;
}

/** `users/{uid}/notifications/{id}` written by the checkFlightStatus
 * scheduler. The only notification type with no actor — it comes from the
 * flight poller, not a person, so its row shows a type icon where the others
 * show an avatar. Written for paid tiers only (the push is a Pro feature). */
export interface FlightStatusNotification {
  id: string;
  type: 'flight_status';
  passId: string;
  flightNumber: string;
  status: BoardingPassStatus;
  read: boolean;
  createdAt: Timestamp;
}

/** A gate change or delay found by checkFlightStatus (spec 2026-10-23). Older apps show it from its saved title/body. */
export interface FlightChangeNotification {
  id: string;
  type: 'flight_change';
  passId: string;
  flightNumber: string;
  change: 'gate' | 'delay';
  gate?: string;
  delayMinutes?: number;
  read: boolean;
  createdAt: Timestamp;
}

/** A booking (or several) arrived by email (functions/src/emailImportFunctions.ts). */
export interface EmailImportNotification {
  id: string;
  type: 'email_import_pass' | 'email_import_reservation' | 'email_import_batch' | 'email_import_loyalty';
  passId?: string;
  reservationId?: string;
  emailImportId?: string;
  /** email_import_loyalty: the program whose balance changed. */
  programId?: string;
  title: string;
  body: string;
  read: boolean;
  createdAt: Timestamp;
}

export type AppNotification =
  | EmailImportNotification
  | TripInviteNotification
  | TripInviteAcceptedNotification
  | PostLikeNotification
  | PostCommentNotification
  | CommentReplyNotification
  | CommentLikeNotification
  | FollowRequestNotification
  | FollowAcceptedNotification
  | FlightStatusNotification
  | FlightChangeNotification;

// ── Direct messaging ─────────────────────────────────────────────────────

export type DmThreadType = 'direct' | 'group';

/** `dmThreads/{threadId}` — created only via the `createDmThread` Cloud
 * Function (Admin SDK); see firestore.rules `dmThreads` create/update: if
 * false. `threadId` is a deterministic sorted pair for `type: 'direct'`
 * (get-or-create, so "Message" always resolves to the same thread), or an
 * auto-generated ID for `type: 'group'`. */
export interface DmThread {
  id: string;
  type: DmThreadType;
  participants: string[];
  createdByUid: string;
  createdAt: Timestamp;
  lastMessageText: string | null;
  lastMessageAt: Timestamp | null;
  lastMessageSenderUid: string | null;
}

/** `dmThreads/{threadId}/messages/{messageId}` — client-writable directly
 * (no callable needed to send), append-only. */
/** A trip shared in a message: what its card renders without reading the
 * trip. Tapping opens `/trip/{tripId}`, where the trip's own rules decide. */
export interface DmTripSnapshot {
  tripId: string;
  title: string;
  coverImageUrl: string | null;
  placeLabel: string;
  dateRange: string | null;
  /** True when the message text is the sender's own note, not the fallback. */
  note: boolean;
}

export interface DmMessage {
  id: string;
  senderUid: string;
  /** Always set — older apps read only this. For a shared trip it's the note,
   * or a fallback naming the trip (see `utils/tripShare.ts`). */
  text: string;
  createdAt: Timestamp;
  /** A shared trip, rendered as a card. */
  trip?: DmTripSnapshot;
}

// ── Budget & expenses ───────────────────────────────────────────────────────

export type ExpenseCategory = 'food' | 'lodging' | 'transport' | 'activities' | 'shopping' | 'other';

/** `trips/{tripId}/expenses/{expenseId}` — a shared ledger, not a payment
 * rail: this tracks who paid and who the cost should split among, it never
 * moves money. Any collaborator can add/edit/delete, same trust model as
 * splitting a real bill together (firestore.rules mirrors `days`). */
export interface Expense {
  id: string;
  title: string;
  amount: number;
  category: ExpenseCategory;
  /** uid of whoever actually paid. */
  paidByUid: string;
  /** uids the cost splits evenly among (v1: equal split only) — usually
   * every current trip member, but editable per-expense (e.g. a solo
   * activity only one person did). */
  splitAmongUids: string[];
  createdByUid: string;
  createdAt: Timestamp;
}

// ── Packing list ────────────────────────────────────────────────────────────

/** `trips/{tripId}/packingItems/{itemId}` — generated once from
 * services/packingTemplates.ts on first open (owner-gated, mirrors
 * useTripCoverResolver's silent-once-owner-only precedent), then editable by
 * any collaborator. Being a collaborator IS the "share this list" mechanism
 * — same as expenses and the itinerary itself, no separate share action. */
export interface PackingItem {
  id: string;
  label: string;
  /** Free-text category key (e.g. "Essentials", "Beach gear") — not an enum,
   * since services/packingTemplates.ts's category set can grow without a
   * type/rules change, and a manually-added item can invent its own. */
  category: string;
  checked: boolean;
  /** false for generated-template items, true for anything the user typed
   * in themselves — display-only distinction, not access control. */
  isCustom: boolean;
  addedByUid: string;
  createdAt: Timestamp;
}

export type ActivityType = 'flight' | 'hotel' | 'restaurant' | 'activity' | 'transport' | 'free';

export interface TripActivity {
  /** 'user' when the title was typed by hand: lookups never rename it, and only pin a place sharing a word with it (utils/groundingQueue typedStopMatches). */
  titleSource?: 'user';
  /** Marked booked in the app after GetYourGuide/Viator (utils/tripTours) — the partner's name. */
  bookedVia?: string;
  /** The wallet booking this stop came from (`auto`) or was attached to — functions/src/bookingStops.ts. */
  fromBooking?: { kind: 'boarding_pass' | 'reservation'; id: string; ownerUid: string; auto: boolean };
  id: string;
  type: ActivityType;
  title: string;
  placeId: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  startTime: string | null;    // "14:30" wall-clock, NOT a Timestamp
  endTime: string | null;
  durationMinutes: number | null;
  notes: string;
  bookingRef: string | null;
  cost: number | null;
  currency: string | null;
  mediaUrls: string[];
  order: number;
  createdAt: Timestamp;
  /**
   * Human-readable, geographically-qualified search string (e.g. "Louvre
   * Museum, Paris") set by AI generation for a stop the client still has to
   * resolve to real coordinates. Always null for manually-created activities,
   * and for anything that arrived already positioned.
   *
   * Two separate properties, easily confused:
   *
   *   - GROUNDED = `lat != null && lng != null`. The stop can be pinned on the
   *     map. This is the predicate every consumer wants (TripMapView's
   *     collectStops, TripRecapSheet's totals, selectStopsToGround).
   *   - ENRICHED = `placeId != null`. The stop additionally has a Google
   *     identity, so it can be looked up for photos/hours/rating.
   *
   * Grounded does NOT imply enriched. Most stops are grounded by Mapbox inside
   * the destination's bounding box and carry `placeId: null` forever unless
   * someone opens them; only the Google fallback yields a placeId. Treating
   * `placeId` as the grounded test hides the majority of pins.
   *
   * `searchQuery` outlives grounding — it is not cleared once a stop resolves,
   * so it is not a "still ungrounded" flag either. Pair it with the coordinate
   * test: a stop with a searchQuery, no coordinates, and no `groundingFailedAt`
   * is what the background pass picks up.
   */
  searchQuery: string | null;
  /**
   * The real business this stop was grounded to ("Hyatt Regency Mission
   * Bay"), when grounding found one. Absent on manual stops and on anything
   * grounded before 1.0.1. The title is for reading; this is what the place
   * sheet and the Booking.com hand-off search for.
   */
  placeName?: string | null;
  /**
   * Manual visited-tracking (TM-2) — no GPS, set only by the owner tapping
   * "Mark visited". `visitedAt` is reset to null (not omitted) on unvisit,
   * so every activity has a consistent shape to query/derive from later —
   * a future feed post can be built directly from
   * `trip.days[].activities[].filter(a => a.visited)` (title, mediaUrls,
   * placeId/lat/lng, notes-as-caption) with no migration, since tracking
   * lives on the same document the feed would read.
   */
  visited: boolean;
  visitedAt: Timestamp | null;
  /** Set when both providers failed to ground this stop. Prevents the
   *  automatic pass from re-billing an unresolvable stop on every trip open —
   *  the previous in-memory set died on unmount, which was harmless only while
   *  grounding was user-initiated. */
  groundingFailedAt: Timestamp | null;
}

export interface TripDay {
  id: string;
  dayNumber: number;
  /** Which destination this day belongs to, for multi-city trips. Null on
   *  older trips; resolveDayDestinationIndices() infers those. */
  destinationIndex: number | null;
  date: Timestamp | null;
  title: string;
  notes: string;
  activities: TripActivity[];  // loaded client-side from subcollection
}

export interface TripWithDays extends Trip {
  days: TripDay[];
}

export interface CreateTripInput {
  title: string;
  description: string;
  destination: Destination;
  additionalDestinations: Destination[];
  startDate: Date | null;
  endDate: Date | null;
  visibility: TripVisibility;
  tags: string[];
  coverImageUrl: string | null;
  isAiGenerated: boolean;
}

export interface UpdateTripInput {
  /** A new AI trip's days were ordered once for the least travel (utils/tidyDays). */
  daysTidied?: boolean;
  title?: string;
  description?: string;
  coverImageUrl?: string | null;
  /** The place a key-less cover address is refreshed by (functions/src/coverRefresh.ts). */
  coverPlaceId?: string;
  coverRefreshedAtMs?: number;
  regionName?: string | null;
  destination?: Destination;
  additionalDestinations?: Destination[];
  visibility?: TripVisibility;
  tags?: string[];
  startDate?: Date | null;
  endDate?: Date | null;
  status?: TripStatus;
}

// ── Wallet ──────────────────────────────────────────────────────────────────

export type BoardingPassStatus = 'upcoming' | 'checked_in' | 'boarded' | 'completed' | 'cancelled';
export type BarcodeFormat = 'aztec' | 'qr' | 'pdf417' | 'code128';

export interface BoardingPass {
  id: string;
  ownerUid: string;
  airline: string;
  flightNumber: string;
  origin: string;           // IATA airport code, e.g. "JFK"
  originCity: string;
  destination: string;      // IATA airport code, e.g. "LHR"
  destinationCity: string;
  departureTime: string;    // ISO 8601
  arrivalTime?: string;     // ISO 8601
  seat?: string;
  boardingGroup?: string;
  gate?: string;
  terminal?: string;        // new — not yet populated by any automated flow; manual entry only until the future flight-monitoring project
  barcode?: string;         // raw barcode string
  barcodeFormat?: BarcodeFormat;
  status: BoardingPassStatus;
  createdAt: string;        // ISO 8601
  /** 'email' when it arrived through the forwarding address (functions/src/emailImportFunctions.ts). */
  source?: 'email';
  /** Linked trip (Pro; utils/walletLink.ts, functions/src/bookingMatch.ts). */
  tripId?: string | null;
  /** 'auto' links may be re-decided when the trip changes; 'manual' never are. */
  tripLink?: 'auto' | 'manual' | null;
  /** Trips for the "Is this for a trip?" card. */
  tripSuggestions?: string[];
  /** "Not for a trip" / Undo — never matched automatically again. */
  tripLinkDismissed?: boolean;
  /** false keeps it from the trip's other members; unset = shared (functions/src/sharedBookings.ts). */
  sharedWithTrip?: boolean;
  /** false hides it from the user's calendar feed (functions/src/calendarFeed.ts); unset = shown. */
  showInCalendar?: boolean;
  placeCity?: string;
  /** ISO 3166-1 alpha-2. For a flight, the destination's. */
  placeCountryCode?: string;
  /** Departure day as printed, `YYYY-MM-DD` (local to the departure airport). */
  localDate?: string;
  originCountryCode?: string;
  confirmationCode?: string;
  /** Minutes late, from live flight status (checkFlightStatus). */
  delayMinutes?: number;
  /** Day-of assistant (server-written): reminder stamps and the leave-for-the-airport time. */
  dayOf?: { key?: string; checkInSentAtMs?: number; leaveByMs?: number; driveMin?: number | null; bufferMin?: number; leaveSentAtMs?: number };
  /** Smart import (spec 2026-12-11): newest first, ≤ 20. */
  importHistory?: { atMs: number; sentAtMs: number; source: 'email' | 'calendar'; changes: { field: string; from: unknown; to: unknown }[]; undone?: boolean }[];
  lastImportSentAtMs?: number;
  /** The email's value for fields the person edited by hand (never overwritten): "The email says … · Use it". */
  importSuggestions?: Record<string, unknown>;
  /** Saved by an import that looked like this booking but couldn't be sure: "Merge / Keep both". */
  possibleDuplicateOf?: string | null;
  cancelledByImport?: { sentAtMs: number } | null;
  /** Fields the person edited by hand — imports suggest instead of overwriting them. */
  userEdited?: string[];
}

export type ReservationType = 'hotel' | 'airbnb' | 'rental_car' | 'restaurant' | 'activity' | 'show' | 'transit';

export interface Reservation {
  id: string;
  ownerUid: string;
  type: ReservationType;
  title: string;            // e.g. "The Ritz-Carlton, Tokyo"
  confirmationCode: string;
  /** Calendar date, `YYYY-MM-DD` — a day, not an instant. Read and written
   * only through utils/calendarDate.ts; storing it as a timestamp makes it
   * render a day early anywhere behind UTC. */
  checkIn?: string;
  /** Calendar date, `YYYY-MM-DD` — see checkIn. */
  checkOut?: string;
  address?: string;
  notes?: string;
  attachmentUrls?: string[];
  createdAt: string;
  // ── Transit (type 'transit': train / bus / ferry). Times are as printed on
  // the ticket ("09:19", local to each station) and never converted.
  transitMode?: 'train' | 'bus' | 'ferry';
  operator?: string;
  fromPlace?: string;
  toPlace?: string;
  departureLocalTime?: string;
  arrivalLocalTime?: string;
  seat?: string;
  /** Table or ticket time, "HH:MM" as printed (restaurant / activity / show). */
  time?: string;
  originCity?: string;
  originCountryCode?: string;
  /** 'email' when it arrived through the forwarding address (functions/src/emailImportFunctions.ts). */
  source?: 'email';
  /** Linked trip (Pro; utils/walletLink.ts, functions/src/bookingMatch.ts). */
  tripId?: string | null;
  /** 'auto' links may be re-decided when the trip changes; 'manual' never are. */
  tripLink?: 'auto' | 'manual' | null;
  /** Trips for the "Is this for a trip?" card. */
  tripSuggestions?: string[];
  /** "Not for a trip" / Undo — never matched automatically again. */
  tripLinkDismissed?: boolean;
  /** false keeps it from the trip's other members; unset = shared (functions/src/sharedBookings.ts). */
  sharedWithTrip?: boolean;
  /** false hides it from the user's calendar feed (functions/src/calendarFeed.ts); unset = shown. */
  showInCalendar?: boolean;
  placeCity?: string;
  /** ISO 3166-1 alpha-2. For a flight, the destination's. */
  placeCountryCode?: string;
  /** Smart import (spec 2026-12-11): newest first, ≤ 20. */
  importHistory?: { atMs: number; sentAtMs: number; source: 'email' | 'calendar'; changes: { field: string; from: unknown; to: unknown }[]; undone?: boolean }[];
  lastImportSentAtMs?: number;
  /** The email's value for fields the person edited by hand (never overwritten): "The email says … · Use it". */
  importSuggestions?: Record<string, unknown>;
  /** Saved by an import that looked like this booking but couldn't be sure: "Merge / Keep both". */
  possibleDuplicateOf?: string | null;
  cancelledByImport?: { sentAtMs: number } | null;
  /** Fields the person edited by hand — imports suggest instead of overwriting them. */
  userEdited?: string[];
}

export type LoyaltyUnit = 'miles' | 'points' | 'nights' | 'segments';
export type LoyaltyTier = 'standard' | 'silver' | 'gold' | 'platinum' | 'diamond';

export interface LoyaltyProgram {
  id: string;
  ownerUid: string;
  programType: 'airline' | 'hotel' | 'car_rental' | 'credit_card' | 'other';
  programName: string;      // e.g. "Delta SkyMiles"
  memberNumber?: string;
  balance: number;
  unit: LoyaltyUnit;
  tier?: LoyaltyTier;
  /** Calendar date, `YYYY-MM-DD` — see Reservation.checkIn. */
  expiryDate?: string;
  isManual: boolean;        // true = user entered manually, false = scanned/synced
  createdAt: string;
  /** 'email' when a forwarded statement last set the balance (functions/src/loyaltyImport.ts). */
  source?: 'email';
  /** `YYYY-MM-DD` the saved balance is as of; an older statement never overwrites it. */
  balanceAsOf?: string;
}
