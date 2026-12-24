import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Platform,
  Animated,
} from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import { SPRING } from '@/constants/motion';
import { BlurView } from 'expo-blur';
import * as Haptics from 'expo-haptics';
import { router } from 'expo-router';
import { MapPin, X, ArrowRight, NavigationArrow, Star, Clock, Plus, Ticket } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import type { ThemeColors } from '@/constants/colors';
import { usePlacesStore, type EnrichedPlace } from '@/stores/usePlacesStore';
import type { ActivityType } from '@/types';
import { PlaceReviewsSummary } from '@/components/places/PlaceReviewsSummary';
import { bookingCountry, buildBookingAction, type BookingAction } from '@/utils/bookingLinks';
import { PARTNER_TEMPLATES } from '@/utils/partnerLinks';
import { activityPartner, activityPartnerUrl, isSightType, partnerIdsFromEnv, PARTNER_NAME } from '@/utils/activityBooking';
import * as WebBrowser from 'expo-web-browser';
import { enrichPlaceById } from '@/services/places/googlePlaces';
import { openDirections } from '@/services/openDirections';
import { placePhotoUris } from '@/services/places/placePhotos';
import { Image as CachedImage } from 'expo-image';
import { AddToTripSheet } from '@/components/search/AddToTripSheet';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';

interface Props {
  place: EnrichedPlace;
  slideAnim: Animated.Value;
  bottomInset: number;
  onDismiss: () => void;
  /**
   * When provided, the "Add to Trip" button calls this directly instead of
   * opening the trip-picker AddToTripSheet — used when the sheet is already
   * scoped to a specific trip/day (e.g. Phase 4's "Add stop to this day"),
   * where asking the user to pick a trip again would be redundant. Omit to
   * keep the default Search-tab behavior (open the trip picker).
   */
  onAddToTrip?: (place: EnrichedPlace) => void;
  /** False inside a full-screen RN Modal (AddStopSheet): the review screens would open behind it. */
  showReviews?: boolean;
  /** Overrides the "Add to Trip" button label — e.g. "Add to This Day". */
  addToTripLabel?: string;
  /**
   * What kind of stop this is, and the trip's dates, when the sheet was
   * opened from an itinerary. Drives the booking hand-off
   * (utils/bookingLinks): hotels go to Booking.com with those dates prefilled.
   * Omitted on the globe, where a tapped place belongs to no trip yet and
   * there are no dates to carry.
   */
  booking?: {
    type: ActivityType | null;
    checkIn: string | null;
    checkOut: string | null;
    /** The city the stop is in, to narrow the Booking.com search. */
    near?: string | null;
    /** That city's country, for a restaurant saved without its own. */
    countryCode?: string | null;
  };
  /**
   * Override the resolved theme palette — search.tsx renders this sheet over
   * its always-dark globe, where useTheme() would otherwise follow the
   * user's light/dark app setting instead of staying pinned dark. Omit for
   * the normal theme-reactive case (e.g. AddStopSheet's light-chrome use).
   * Propagated to the nested AddToTripSheet when it's the one rendering.
   */
  colors?: ThemeColors;
}

// Google returns this Monday-first, one line per day — map JS's Sunday-first
// getDay() (0=Sun..6=Sat) onto it to pull out "today's" line only.
function todaysHoursLine(openingHours: string[] | undefined): string | null {
  if (!openingHours || openingHours.length !== 7) return null;
  const jsDay = new Date().getDay();
  const mondayFirstIndex = (jsDay + 6) % 7;
  return openingHours[mondayFirstIndex] ?? null;
}

const PRICE_LEVEL_LABELS: Record<string, string> = {
  PRICE_LEVEL_FREE: 'Free',
  PRICE_LEVEL_INEXPENSIVE: '$',
  PRICE_LEVEL_MODERATE: '$$',
  PRICE_LEVEL_EXPENSIVE: '$$$',
  PRICE_LEVEL_VERY_EXPENSIVE: '$$$$',
};

function humanizeType(primaryType: string | null | undefined): string | null {
  if (!primaryType) return null;
  return primaryType
    .split('_')
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function PlaceDetailSheet({
  place,
  slideAnim,
  bottomInset,
  onDismiss,
  onAddToTrip,
  addToTripLabel,
  booking,
  colors: colorsOverride,
  showReviews,
}: Props) {
  const { colors: themeColors } = useTheme();
  const colors = colorsOverride ?? themeColors;
  const { getPlace, setPlace } = usePlacesStore();

  // Local display copy — starts as whatever was just selected/tapped, then
  // upgraded in place once the tier2 (photos/rating/hours/summary) fetch
  // resolves. Kept separate from the store's selectedPlace so the sheet can
  // render richer data without search.tsx needing to re-render around it.
  const [displayPlace, setDisplayPlace] = useState<EnrichedPlace>(place);
  const [enrichingTier2, setEnrichingTier2] = useState(false);
  const [addToTripVisible, setAddToTripVisible] = useState(false);

  useEffect(() => {
    setDisplayPlace(place);

    if (place.tier === 'tier2') return; // already rich

    // Cache-first: Flow B (POI tap) may have already tier2-upgraded this exact
    // placeId; reuse it rather than firing a second billed Details call.
    const cached = getPlace(place.placeId);
    if (cached?.tier === 'tier2') {
      setDisplayPlace(cached);
      return;
    }

    let cancelled = false;
    setEnrichingTier2(true);
    enrichPlaceById(place.placeId)
      .then((tier2Fields) => {
        if (cancelled || !tier2Fields) return;
        const upgraded: EnrichedPlace = { ...place, ...tier2Fields, tier: 'tier2' };
        setPlace(upgraded);
        setDisplayPlace(upgraded);
      })
      .catch((err) => console.error('[PlaceDetailSheet] tier2 enrich failed:', err))
      .finally(() => {
        if (!cancelled) setEnrichingTier2(false);
      });

    return () => {
      cancelled = true;
    };
  }, [place, getPlace, setPlace]);

  const handlePlanTrip = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    router.push({
      pathname: '/trip/ai-generate',
      params: {
        destination: displayPlace.name,
        countryCode: displayPlace.countryCode ?? '',
        placeId: displayPlace.placeId,
      },
    });
  }, [displayPlace]);

  const handleOpenAddToTrip = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (onAddToTrip) {
      onAddToTrip(displayPlace);
    } else {
      setAddToTripVisible(true);
    }
  }, [onAddToTrip, displayPlace]);

  const handleCloseAddToTrip = useCallback(() => setAddToTripVisible(false), []);

  // Swipe down to dismiss.
  //
  // All three consumers (the globe, AddStopSheet, a trip stop) animate this
  // sheet in to translateY 0 and out to their own off-screen value, so the
  // gesture only ever needs to know "shown is 0" and hand the dismissal back
  // via onDismiss — each parent already owns its own exit animation.
  //
  // runOnJS(true) is load-bearing, not stylistic: slideAnim is a plain React
  // Native Animated.Value, and react-native-reanimated's babel plugin
  // auto-workletizes these callbacks, which would move setValue onto the UI
  // thread and throw. Same reasoning as the globe's results-sheet pan.
  const sheetHeight = useRef(0);

  const panGesture = useMemo(
    () =>
      Gesture.Pan()
        .runOnJS(true)
        .onUpdate((e) => {
          // Downward only. Dragging up would lift the sheet off its anchor
          // and reveal the screen behind its bottom edge.
          slideAnim.setValue(Math.max(0, e.translationY));
        })
        .onEnd((e) => {
          // A flick counts even if it barely moved — matching how the results
          // sheet reads velocity, so the two feel like the same surface.
          const dismissed =
            e.velocityY > 600 || e.translationY > Math.max(120, sheetHeight.current * 0.3);
          if (dismissed) {
            onDismiss();
            return;
          }
          Animated.spring(slideAnim, { toValue: 0, ...SPRING }).start();
        }),
    [slideAnim, onDismiss],
  );

  // Booking hand-off. From a trip stop: by the stop's type (hotels → Booking.com, sights → tours partner,
  // US and Canadian restaurants → OpenTable, the rest → Maps). On the globe, with no trip: only sights, as tickets and tours (owner, 2026-11-01).
  const partnerIds = partnerIdsFromEnv({
    EXPO_PUBLIC_GYG_PARTNER_ID: process.env.EXPO_PUBLIC_GYG_PARTNER_ID,
    EXPO_PUBLIC_VIATOR_PID: process.env.EXPO_PUBLIC_VIATOR_PID,
    EXPO_PUBLIC_VIATOR_MCID: process.env.EXPO_PUBLIC_VIATOR_MCID,
  });
  const bookingAction = useMemo((): BookingAction | null => (booking
    ? buildBookingAction({
        type: booking.type,
        placeId: displayPlace.placeId,
        name: displayPlace.name,
        near: booking.near ?? null,
        checkIn: booking.checkIn,
        checkOut: booking.checkOut,
        affiliateId: process.env.EXPO_PUBLIC_BOOKING_AFFILIATE_ID ?? null,
        countryCode: bookingCountry(booking.type, displayPlace.countryCode, booking.countryCode),
        partnerIds,
        primaryType: displayPlace.primaryType,
        openTableTemplate: PARTNER_TEMPLATES.openTable,
      })
    : isSightType(displayPlace.primaryType)
      ? {
          label: `Find tickets & tours · ${PARTNER_NAME[activityPartner(displayPlace.countryCode)]}`,
          url: activityPartnerUrl({ name: displayPlace.name, near: null, countryCode: displayPlace.countryCode ?? null }, partnerIds),
        }
      : null),
  // eslint-disable-next-line react-hooks/exhaustive-deps -- partnerIds come from build-time env and never change
  [booking, displayPlace.placeId, displayPlace.name, displayPlace.countryCode, displayPlace.primaryType]);

  const handleBook = useCallback(() => {
    if (!bookingAction) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // In-app browser, not Linking.openURL: the user comes back with a tap
    // rather than having to find the app again, which is the difference
    // between booking and abandoning.
    WebBrowser.openBrowserAsync(bookingAction.url);
  }, [bookingAction]);

  const handleFallback = useCallback(() => {
    if (!bookingAction?.fallback) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    WebBrowser.openBrowserAsync(bookingAction.fallback.url);
  }, [bookingAction]);

  const typeLabel = humanizeType(displayPlace.primaryType);
  const fromTrip = !!booking;
  const hoursLine = todaysHoursLine(displayPlace.openingHours);
  const priceLabel = displayPlace.priceLevel ? PRICE_LEVEL_LABELS[displayPlace.priceLevel] : null;
  // Key-less photo addresses, shared by everyone for 10 days (services/places/placePhotos): drawing Google's keyed
  // media URL billed every photo on every open — October's whole $45 Places bill (2026-11-01).
  const [photoUris, setPhotoUris] = useState<string[]>([]);
  const [photosLoading, setPhotosLoading] = useState(false);
  const photoKey = displayPlace.photoNames?.slice(0, 4).join('|') ?? '';
  useEffect(() => {
    let live = true;
    setPhotoUris([]);
    setPhotosLoading(false);
    if (!displayPlace.placeId || !photoKey) return;
    setPhotosLoading(true);
    placePhotoUris(displayPlace.placeId, photoKey.split('|')).then((uris) => {
      if (live) { setPhotoUris(uris); setPhotosLoading(false); }
    });
    return () => { live = false; };
  }, [displayPlace.placeId, photoKey]);
  // Photos with their index in photoNames, so each keeps its own credit even when one failed to load.
  const railPhotos = useMemo(() => photoUris.map((uri, index) => ({ uri, index })).filter((p) => p.uri), [photoUris]);
  const hasPhotos = railPhotos.length > 0;

  const sheetContent = (
    <View style={[styles.content, { paddingBottom: bottomInset + Spacing['4'] }]}>
      <View style={[styles.handle, !colorsOverride && { backgroundColor: colors.background.cardBorder }]} />

      {/* Place identity row — the "ABOUT THIS PLACE" eyebrow deliberately
          mirrors JournalSheet's "YOUR VISIT" one: Google's public place data
          vs. the owner's personal photos/note are two different things, and
          this is the one visual cue guaranteed to appear on both sheets. */}
      <View style={styles.header}>
        <View style={styles.iconBubble}>
          <MapPin size={22} color={colors.brand.purple} weight="duotone" />
        </View>
        <View style={styles.textBlock}>
          <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>ABOUT THIS PLACE</Text>
          <Text style={[styles.name, { color: colors.text.primary }]} numberOfLines={1}>
            {displayPlace.name}
          </Text>
          {typeLabel ? (
            <Text style={[styles.typeLabel, { color: colors.brand.purple }]} numberOfLines={1}>
              {typeLabel}
            </Text>
          ) : null}
        </View>
        <TouchableOpacity onPress={onDismiss} hitSlop={12} style={styles.dismissBtn}>
          <X size={18} color={colors.text.tertiary} weight="bold" />
        </TouchableOpacity>
      </View>

      {displayPlace.address ? (
        <Text style={[styles.secondary, { color: colors.text.tertiary }]} numberOfLines={1}>
          {displayPlace.address}
        </Text>
      ) : displayPlace.countryCode ? (
        <Text style={[styles.secondary, { color: colors.text.tertiary }]}>
          {displayPlace.countryCode}
        </Text>
      ) : null}

      {/* Photo rail — up to 4 key-less photo addresses, looked up once photoNames exist */}
      {hasPhotos ? (
        <View style={styles.photoRail}>
          <FlashList
            horizontal
            data={railPhotos}
            keyExtractor={(p) => p.uri}
            showsHorizontalScrollIndicator={false}
            renderItem={({ item }) => (
              <View>
                <CachedImage
                  source={{ uri: item.uri }}
                  style={styles.photo}
                  contentFit="cover"
                  cachePolicy="disk"
                />
                {/* Google asks apps to show each Places photo's author. */}
                {displayPlace.photoCredits?.[item.index] ? (
                  <Text style={styles.photoCredit} numberOfLines={1}>{`Photo: ${displayPlace.photoCredits[item.index]}`}</Text>
                ) : null}
              </View>
            )}
          />
        </View>
      ) : enrichingTier2 || photosLoading ? (
        <View style={styles.photoRailSkeleton}>
          {[0, 1, 2].map((i) => (
            <View
              key={i}
              style={[styles.photoSkeletonBox, { backgroundColor: colors.background.card }]}
            />
          ))}
        </View>
      ) : null}

      {/* Rating + price row */}
      {displayPlace.rating != null ? (
        <View style={styles.metaRow}>
          <Star size={16} color={colors.accent.amber} weight="duotone" />
          <Text style={[styles.metaText, { color: colors.text.primary }]}>
            {displayPlace.rating.toFixed(1)}
          </Text>
          {displayPlace.userRatingCount != null ? (
            <Text style={[styles.metaMuted, { color: colors.text.tertiary }]}>
              ({displayPlace.userRatingCount.toLocaleString()})
            </Text>
          ) : null}
          {priceLabel ? (
            <Text style={[styles.metaMuted, { color: colors.text.tertiary }]}>· {priceLabel}</Text>
          ) : null}
        </View>
      ) : null}

      {/* Today's hours */}
      {hoursLine ? (
        <View style={styles.metaRow}>
          <Clock size={16} color={colors.accent.teal} weight="duotone" />
          <Text style={[styles.metaText, { color: colors.text.secondary }]} numberOfLines={1}>
            {hoursLine}
          </Text>
        </View>
      ) : null}

      {/* Editorial summary */}
      {displayPlace.summary ? (
        <Text style={[styles.summary, { color: colors.text.secondary }]} numberOfLines={4}>
          {displayPlace.summary}
        </Text>
      ) : null}

      {/* CTAs */}
      {bookingAction ? (
        <TouchableOpacity
          style={[styles.planBtn, { backgroundColor: colors.brand.purple }]}
          onPress={handleBook}
          activeOpacity={0.85}
          accessibilityRole="link"
          accessibilityLabel={bookingAction.label}
        >
          <Ticket size={18} color="#ffffff" weight="bold" />
          <Text style={styles.planBtnText}>{bookingAction.label}</Text>
          <ArrowRight size={16} color="rgba(255,255,255,0.7)" weight="bold" />
        </TouchableOpacity>
      ) : null}
      {bookingAction?.fallback ? (
        <TouchableOpacity style={styles.fallbackLink} onPress={handleFallback} activeOpacity={0.7} accessibilityRole="link">
          <Text style={[styles.fallbackText, { color: colors.text.secondary }]}>{bookingAction.fallback.label}</Text>
        </TouchableOpacity>
      ) : null}

      {/* Open in Maps (owner, 2026-11-08). */}
      {displayPlace.lat != null && displayPlace.lng != null ? (
        <TouchableOpacity
          style={[styles.directionsBtn, { borderColor: colors.background.cardBorder }]}
          onPress={() => openDirections({ name: displayPlace.name, lat: displayPlace.lat, lng: displayPlace.lng, placeId: displayPlace.placeId || null })}
          activeOpacity={0.85}
          accessibilityRole="button"
          accessibilityLabel={`Directions to ${displayPlace.name}`}
        >
          <NavigationArrow size={16} color={colors.text.primary} weight="bold" />
          <Text style={[styles.directionsText, { color: colors.text.primary }]}>Directions</Text>
        </TouchableOpacity>
      ) : null}

      {/* Opened from a trip stop, you're already planning a trip here — its place is
          photos and reviews instead (PlaceReviewsSummary below). */}
      {!fromTrip && (
      <TouchableOpacity
        style={[bookingAction ? styles.addToTripBtn : styles.planBtn, bookingAction ? { borderColor: colors.brand.purple } : { backgroundColor: colors.brand.purple }]}
        onPress={handlePlanTrip}
        activeOpacity={0.85}
      >
        {/* Outlined (purple on the sheet) when the booking button above is the filled one. */}
        <NavigationArrow size={18} color={bookingAction ? colors.brand.purple : '#ffffff'} weight="bold" />
        <Text style={[styles.planBtnText, bookingAction ? { color: colors.brand.purple } : null]}>Plan a trip here</Text>
        <ArrowRight size={16} color={bookingAction ? colors.brand.purple : 'rgba(255,255,255,0.7)'} weight="bold" />
      </TouchableOpacity>
      )}

      <TouchableOpacity
        style={[styles.addToTripBtn, { borderColor: colors.brand.purple }]}
        onPress={handleOpenAddToTrip}
        activeOpacity={0.85}
      >
        <Plus size={18} color={colors.brand.purple} weight="bold" />
        <Text style={[styles.addToTripBtnText, { color: colors.brand.purple }]}>
          {addToTripLabel ?? 'Add to Trip'}
        </Text>
      </TouchableOpacity>

      {/* Travelers' photos and reviews (docs/superpowers/specs/2026-10-09-place-reviews-design.md). Only a
          Google place id is shared by everyone; a Mapbox-only stop has none, so nothing to review yet. */}
      {displayPlace.placeId && showReviews !== false ? (
        <PlaceReviewsSummary placeId={displayPlace.placeId} placeName={displayPlace.name} colors={colors} fromTrip={fromTrip} />
      ) : null}

      {/* Required Google attribution — must appear whenever Google place data is shown */}
      <Text style={[styles.attribution, { color: colors.text.tertiary }]}>
        Powered by Google
      </Text>
    </View>
  );

  return (
    <>
      <GestureDetector gesture={panGesture}>
      <Animated.View
        style={[styles.sheet, { transform: [{ translateY: slideAnim }] }]}
        onLayout={(e) => { sheetHeight.current = e.nativeEvent.layout.height; }}
      >
        {/* Frosted only over the dark globe (search.tsx passes DarkColors). On
            every other screen it's a solid card — a dark blur over a light
            trip page read as see-through, with the itinerary showing behind. */}
        {!colorsOverride ? (
          <View style={[styles.fill, { backgroundColor: colors.background.elevated }]}>
            {sheetContent}
          </View>
        ) : Platform.OS === 'ios' ? (
          <BlurView intensity={80} tint="dark" style={styles.fill}>
            {sheetContent}
          </BlurView>
        ) : (
          <View style={[styles.fill, styles.androidBg]}>
            {sheetContent}
          </View>
        )}
      </Animated.View>
      </GestureDetector>

      {onAddToTrip ? null : (
        <AddToTripSheet
          visible={addToTripVisible}
          place={displayPlace}
          onClose={handleCloseAddToTrip}
          colors={colorsOverride}
        />
      )}
    </>
  );
}

const styles = StyleSheet.create({
  photoCredit: { position: 'absolute', left: 6, right: 6, bottom: 4, fontSize: 9, color: 'rgba(255,255,255,0.9)', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 3 },
  directionsBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing['2'], minHeight: 44, borderRadius: BorderRadius.lg, borderWidth: StyleSheet.hairlineWidth, marginTop: Spacing['2'] },
  directionsText: { fontSize: FontSize.base, fontWeight: FontWeight.medium },
  sheet: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopLeftRadius: BorderRadius['2xl'] ?? 24,
    borderTopRightRadius: BorderRadius['2xl'] ?? 24,
    overflow: 'hidden',
  },
  fill: { flex: 1 },
  androidBg: { backgroundColor: 'rgba(10,10,26,0.96)' },

  content: { padding: Spacing['5'], gap: Spacing['3'] },
  handle: {
    width: 36,
    height: 4,
    // Was decorative; the sheet is draggable now, so it is a real
    // affordance and reads a little stronger.
    backgroundColor: 'rgba(255,255,255,0.35)',
    borderRadius: 2,
    alignSelf: 'center',
    marginBottom: Spacing['2'],
  },

  header: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'] },
  iconBubble: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(167,139,250,0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  textBlock: { flex: 1 },
  eyebrow: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semiBold,
    letterSpacing: 0.08 * FontSize.xs,
    marginBottom: 2,
  },
  name: { fontSize: FontSize.lg, fontWeight: FontWeight.bold },
  typeLabel: { fontSize: FontSize.xs, fontWeight: FontWeight.semiBold, marginTop: 2 },
  secondary: { fontSize: FontSize.sm, marginTop: -Spacing['2'] },
  dismissBtn: { padding: Spacing['2'] },

  photoRail: { height: 140 },
  photo: {
    width: 200,
    height: 140,
    borderRadius: BorderRadius.lg,
    marginRight: Spacing['2'],
    backgroundColor: 'rgba(255,255,255,0.05)',
  },
  photoRailSkeleton: { flexDirection: 'row', gap: Spacing['2'], height: 140 },
  photoSkeletonBox: { width: 200, height: 140, borderRadius: BorderRadius.lg },

  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing['1'] },
  metaText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
  metaMuted: { fontSize: FontSize.sm },

  summary: { fontSize: FontSize.sm, lineHeight: FontSize.sm * 1.5 },

  planBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing['2'],
    borderRadius: BorderRadius.xl,
    paddingVertical: Spacing['4'],
    paddingHorizontal: Spacing['5'],
    marginTop: Spacing['1'],
  },
  fallbackLink: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  fallbackText: { fontSize: FontSize.sm },
  planBtnText: {
    flex: 1,
    fontSize: FontSize.base,
    fontWeight: FontWeight.bold,
    color: '#ffffff',
  },

  addToTripBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing['2'],
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    paddingVertical: Spacing['4'],
    paddingHorizontal: Spacing['5'],
    backgroundColor: 'rgba(167,139,250,0.08)',
  },
  addToTripBtnText: {
    fontSize: FontSize.base,
    fontWeight: FontWeight.bold,
  },

  attribution: {
    fontSize: FontSize.xs ?? 11,
    textAlign: 'center',
    marginTop: -Spacing['2'],
  },
});
