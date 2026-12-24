/**
 * A catalog destination: its photo, what it's like, the itineraries that go
 * there (Supernova picks first, then travelers'), and the places those
 * itineraries keep including. One action — plan a trip here with AI.
 *
 * Navigated to via router.push('/destination/<slug>') from Explore, a globe
 * pin, or a search row. Reads the cached catalog (useDestinations), so a cold
 * deep link loads it too.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Animated, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import * as WebBrowser from 'expo-web-browser';
import { ArrowLeft, ArrowSquareOut, Compass, MapPin, MapTrifold, Ticket } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useLayout } from '@/hooks/useLayout';
import { useDestination, useDestinationTrips } from '@/hooks/useDestinations';
import { useAuthorProfiles } from '@/hooks/useAuthorProfiles';
import { TripCard } from '@/components/trip/TripCard';
import { PlaceDetailSheet } from '@/components/search/PlaceDetailSheet';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadErrorState } from '@/components/ui/LoadErrorState';
import { ScreenEntrance } from '@/components/ui/ScreenEntrance';
import { SkeletonBlock, SkeletonCard } from '@/components/ui/Skeleton';
import { TypeIconBubble } from '@/components/ui/TypeIconBubble';
import { activityIcon } from '@/constants/icons';
import { SPRING } from '@/constants/motion';
import { activityPartner, partnerIdsFromEnv, PARTNER_NAME, thingsToDoUrl } from '@/utils/activityBooking';
import { BorderRadius, Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';
import {
  REGION_CHIPS, VIBE_CHIPS, placeShare, topPlaceToPlace, type TopPlace,
} from '@/utils/destinations';
import type { EnrichedPlace } from '@/stores/usePlacesStore';
import type { Trip } from '@/types';

const HERO_HEIGHT = 360;
const SHEET_CLOSED = 600;

export default function DestinationScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { cardListColumns } = useLayout();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const { destination, isLoading, isError, refetch } = useDestination(slug ?? '');
  const { editorial, community, isLoading: tripsLoading } = useDestinationTrips(slug ?? '');
  const allTrips = useMemo(() => [...editorial, ...community], [editorial, community]);
  const { data: authors = {} } = useAuthorProfiles(allTrips.map((t) => t.authorUid));

  const [photoFailed, setPhotoFailed] = useState(false);
  // Light status bar over the photo, dark once the canvas is under it.
  const [pastHero, setPastHero] = useState(false);
  const handleScroll = useCallback((e: { nativeEvent: { contentOffset: { y: number } } }) => {
    const next = e.nativeEvent.contentOffset.y > HERO_HEIGHT - insets.top - 44;
    setPastHero((prev) => (prev === next ? prev : next));
  }, [insets.top]);
  // Once the hero has scrolled away, a canvas strip sits under the status bar so the
  // clock never lands on the content scrolling beneath it (build 39: the CTA did).
  const barFade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(barFade, { toValue: pastHero ? 1 : 0, duration: 180, useNativeDriver: true }).start();
  }, [pastHero, barFade]);
  const [place, setPlace] = useState<EnrichedPlace | null>(null);
  const placeSlide = useRef(new Animated.Value(SHEET_CLOSED)).current;

  const handleBack = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.back();
  }, []);

  const openPlace = useCallback((p: TopPlace) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setPlace(topPlaceToPlace(p));
    Animated.spring(placeSlide, { toValue: 0, ...SPRING }).start();
  }, [placeSlide]);

  const closePlace = useCallback(() => {
    Animated.spring(placeSlide, { toValue: SHEET_CLOSED, ...SPRING }).start(() => setPlace(null));
  }, [placeSlide]);

  const planHere = useCallback(() => {
    if (!destination) return;
    router.push({
      pathname: '/trip/ai-generate',
      params: {
        destination: destination.name,
        countryCode: destination.countryCode,
        // An empty string would reach the form as a "place" — omit it instead.
        ...(destination.placeId ? { placeId: destination.placeId } : {}),
      },
    });
  }, [destination]);

  const createByHand = useCallback(() => {
    router.push('/trip/new');
  }, []);

  const openTrip = useCallback((id: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/trip/${id}`);
  }, []);

  const backButton = (
    <TouchableOpacity
      onPress={handleBack}
      style={[styles.back, { top: insets.top + Spacing['2'], backgroundColor: 'rgba(0,0,0,0.35)' }]}
      accessibilityLabel="Back"
      hitSlop={6}
    >
      <ArrowLeft size={20} color="#fff" weight="bold" />
    </TouchableOpacity>
  );

  // ── Loading: skeleton in the page's own shape ──
  if (isLoading && !destination) {
    return (
      <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
        <SkeletonBlock height={HERO_HEIGHT} radius={0} />
        <View style={styles.body}>
          <SkeletonBlock width={120} height={12} />
          <SkeletonBlock width={220} height={30} />
          <SkeletonBlock height={52} radius={BorderRadius.lg} />
        </View>
        {backButton}
      </View>
    );
  }

  if (!destination && isError) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.background.primary, paddingTop: insets.top }]}>
        <LoadErrorState title="Couldn't load this destination" onRetry={refetch} />
        {backButton}
      </View>
    );
  }

  // ── Unknown slug (catalog loaded, no such destination) ──
  if (!destination) {
    return (
      <View style={[styles.fill, styles.center, { backgroundColor: colors.background.primary, paddingTop: insets.top }]}>
        <EmptyState
          icon={Compass}
          title="This destination isn't in our guide yet"
          description="Explore has every place we cover."
          actionLabel="Back to Explore"
          onAction={handleBack}
          actionHaptic="light"
        />
      </View>
    );
  }

  const regionLabel = REGION_CHIPS.find((r) => r.id === destination.continentChip)?.label ?? '';
  const eyebrow = [destination.countryName, regionLabel].filter(Boolean).join(' · ').toUpperCase();
  const vibeLabels = destination.vibes
    .map((v) => VIBE_CHIPS.find((c) => c.id === v)?.label)
    .filter((l): l is string => !!l);
  const showPhoto = !!destination.coverImageUrl && !photoFailed;
  const cardWidthPct = `${100 / Math.max(1, cardListColumns)}%` as const;

  const renderTrip = (trip: Trip, pick: boolean) => {
    const author = authors[trip.authorUid];
    return (
      <View key={trip.id} style={[styles.tripCell, { width: cardWidthPct }]}>
        <TripCard
          trip={trip}
          onPress={() => openTrip(trip.id)}
          author={author ? { name: author.name, avatarUrl: author.avatarUrl } : null}
          fallbackCoverUrl={destination.coverImageUrl}
          pick={pick}
        />
      </View>
    );
  };

  return (
    <ScreenEntrance>
      <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
        <StatusBar style={pastHero || !showPhoto ? 'auto' : 'light'} />
        <ScrollView
          showsVerticalScrollIndicator={false}
          onScroll={handleScroll}
          scrollEventThrottle={32}
          contentContainerStyle={{ paddingBottom: insets.bottom + 32 }}
        >
          {/* ── Hero ── */}
          <View style={[styles.hero, { backgroundColor: colors.background.sunken }]}>
            {showPhoto ? (
              <>
                <Image
                  source={{ uri: destination.coverImageUrl! }}
                  style={StyleSheet.absoluteFill}
                  contentFit="cover"
                  cachePolicy="disk"
                  transition={200}
                  onError={() => setPhotoFailed(true)}
                />
                {destination.coverCredit ? (
                  <Text style={styles.coverCredit} numberOfLines={1}>{`Photo: ${destination.coverCredit}`}</Text>
                ) : null}
                <LinearGradient
                  colors={['rgba(0,0,0,0.25)', 'transparent'] as [string, string]}
                  locations={[0, 0.35] as [number, number]}
                  style={StyleSheet.absoluteFill}
                />
              </>
            ) : (
              <View style={[StyleSheet.absoluteFill, styles.center]}>
                <MapPin size={40} color={colors.text.disabled} weight="duotone" />
              </View>
            )}
          </View>
          {showPhoto ? (
            <Text style={[styles.attribution, { color: colors.text.tertiary }]}>Powered by Google</Text>
          ) : null}

          <View style={styles.body}>
            {/* ── Title block ── */}
            <View style={styles.titleBlock}>
              <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>{eyebrow}</Text>
              <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">
                {destination.name}
              </Text>
              {vibeLabels.length > 0 ? (
                <View style={styles.tags}>
                  {vibeLabels.map((label) => (
                    <View key={label} style={[styles.tag, { backgroundColor: colors.background.sunken }]}>
                      <Text style={[styles.tagText, { color: colors.text.secondary }]}>{label}</Text>
                    </View>
                  ))}
                </View>
              ) : null}
            </View>

            <Button label="Plan my trip here" variant="hero" size="lg" onPress={planHere} />

            {/* Tours and tickets for the city through an affiliate partner (owner, 2026-11-01). */}
            <TouchableOpacity
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                WebBrowser.openBrowserAsync(thingsToDoUrl(destination.name, destination.countryCode, partnerIdsFromEnv({
                  EXPO_PUBLIC_GYG_PARTNER_ID: process.env.EXPO_PUBLIC_GYG_PARTNER_ID,
                  EXPO_PUBLIC_VIATOR_PID: process.env.EXPO_PUBLIC_VIATOR_PID,
                  EXPO_PUBLIC_VIATOR_MCID: process.env.EXPO_PUBLIC_VIATOR_MCID,
                })));
              }}
              style={[styles.toursRow, { backgroundColor: colors.background.card }]}
              accessibilityRole="link"
              accessibilityLabel={`Things to do in ${destination.name} on ${PARTNER_NAME[activityPartner(destination.countryCode)]}`}
            >
              <Ticket size={20} color={colors.brand.purple} weight="duotone" />
              <View style={styles.toursText}>
                <Text style={[styles.toursTitle, { color: colors.text.primary }]}>{`Things to do in ${destination.name}`}</Text>
                <Text style={[styles.toursSub, { color: colors.text.tertiary }]}>{`Tours and tickets on ${PARTNER_NAME[activityPartner(destination.countryCode)]}`}</Text>
              </View>
              <ArrowSquareOut size={18} color={colors.text.tertiary} weight="bold" />
            </TouchableOpacity>

            {/* ── Itineraries ── */}
            {tripsLoading ? (
              <View style={styles.section}>
                <SkeletonBlock width={140} height={12} />
                <SkeletonCard width="100%" height={200} radius={BorderRadius.xl} />
              </View>
            ) : allTrips.length === 0 ? (
              <EmptyState
                icon={MapTrifold}
                title="Be the first to share a trip here"
                description="Plan one above, set it to public, and it shows up on this page."
                secondaryLabel="Or create one by hand"
                onSecondary={createByHand}
                size="sm"
              />
            ) : (
              <>
                {editorial.length > 0 ? (
                  <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: colors.text.tertiary }]}>SUPERNOVA PICKS</Text>
                    <View style={styles.tripGrid}>{editorial.map((t) => renderTrip(t, true))}</View>
                  </View>
                ) : null}
                {community.length > 0 ? (
                  <View style={styles.section}>
                    <Text style={[styles.sectionTitle, { color: colors.text.tertiary }]}>FROM TRAVELERS</Text>
                    <View style={styles.tripGrid}>{community.map((t) => renderTrip(t, false))}</View>
                  </View>
                ) : null}
              </>
            )}

            {/* ── Places to go ── */}
            {destination.topPlaces.length > 0 ? (
              <View style={styles.section}>
                <Text style={[styles.sectionTitle, { color: colors.text.tertiary }]}>PLACES TO GO</Text>
                {destination.topPlaces.map((p, i) => {
                  const { Icon, color } = activityIcon(p.type);
                  return (
                    <TouchableOpacity
                      key={`${p.name}-${i}`}
                      onPress={() => openPlace(p)}
                      style={[styles.placeRow, i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.background.cardBorder }]}
                      accessibilityLabel={`${p.name}. ${placeShare(p, destination.itineraryCount)}`}
                    >
                      <TypeIconBubble Icon={Icon} color={color} />
                      <View style={styles.placeText}>
                        <Text style={[styles.placeName, { color: colors.text.primary }]} numberOfLines={1}>{p.name}</Text>
                        <Text style={[styles.placeMeta, { color: colors.text.tertiary }]}>
                          {placeShare(p, destination.itineraryCount)}
                        </Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ) : null}
          </View>
        </ScrollView>

        <Animated.View
          pointerEvents="none"
          style={[styles.statusBarBackdrop, { height: insets.top, opacity: barFade, backgroundColor: colors.background.primary }]}
        />
        {backButton}

        {place ? (
          <PlaceDetailSheet
            place={place}
            slideAnim={placeSlide}
            bottomInset={insets.bottom}
            onDismiss={closePlace}
          />
        ) : null}
      </View>
    </ScreenEntrance>
  );
}

const styles = StyleSheet.create({
  // Google asks for the photographer's credit on a Places photo.
  coverCredit: { position: 'absolute', right: Spacing['3'], top: Spacing['2'], maxWidth: '60%', fontSize: 10, color: 'rgba(255,255,255,0.85)', textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 3, zIndex: 2 },
  toursRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], minHeight: 60, borderRadius: BorderRadius.lg, paddingHorizontal: Spacing['4'], paddingVertical: Spacing['3'] },
  toursText: { flex: 1, gap: 2 },
  toursTitle: { fontSize: FontSize.base, fontWeight: FontWeight.semiBold },
  toursSub: { fontSize: FontSize.sm },
  fill: { flex: 1 },
  center: { alignItems: 'center', justifyContent: 'center' },
  hero: { height: HERO_HEIGHT, overflow: 'hidden' },
  back: {
    position: 'absolute',
    left: Spacing['5'],
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  attribution: { fontSize: FontSize.xs, paddingHorizontal: Spacing['5'], marginTop: Spacing['2'] },
  body: { paddingHorizontal: Spacing['5'], paddingTop: Spacing['5'], gap: Spacing['6'] },
  titleBlock: { gap: Spacing['2'] },
  eyebrow: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.08 * 11 },
  title: { fontSize: 30, fontWeight: FontWeight.semiBold, letterSpacing: -0.02 * 30 },
  tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing['2'], marginTop: Spacing['1'] },
  tag: { paddingHorizontal: Spacing['3'], paddingVertical: 6, borderRadius: 999 },
  tagText: { fontSize: FontSize.sm, fontWeight: FontWeight.medium },
  section: { gap: Spacing['3'] },
  sectionTitle: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.08 * 11 },
  tripGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -Spacing['2'] },
  tripCell: { paddingHorizontal: Spacing['2'], paddingBottom: Spacing['4'] },
  statusBarBackdrop: { position: 'absolute', top: 0, left: 0, right: 0 },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], minHeight: 56, paddingVertical: Spacing['2'] },
  placeText: { flex: 1, gap: 2 },
  placeName: { fontSize: 15, fontWeight: FontWeight.medium },
  placeMeta: { fontSize: 13 },
});
