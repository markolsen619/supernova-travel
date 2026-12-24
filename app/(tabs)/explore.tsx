import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Animated,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  Share,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Compass, MapTrifold, UserPlus, X, UsersThree } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useLayout } from '@/hooks/useLayout';
import { columnWidth } from '@/utils/layout';
import { useExplore } from '@/hooks/useExplore';
import { useAuthorProfiles } from '@/hooks/useAuthorProfiles';
import { useDestinations } from '@/hooks/useDestinations';
import { filterDestinations, REGION_CHIPS, VIBE_CHIPS, type RegionChip, type VibeChip } from '@/utils/destinations';
import { DestinationCard } from '@/components/explore/DestinationCard';
import { FilterChips } from '@/components/explore/FilterChips';
import { UserSuggestion } from '@/components/explore/UserSuggestion';
import { TripGrid } from '@/components/explore/TripGrid';
import { FromTravelersRow } from '@/components/explore/FromTravelersRow';
import { SkeletonCard, SkeletonListRow } from '@/components/ui/Skeleton';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadErrorState } from '@/components/ui/LoadErrorState';
import { ScreenEntrance } from '@/components/ui/ScreenEntrance';
import { ScreenHeaderStar } from '@/components/ui/ScreenHeaderStar';
import { BorderRadius, Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';
import { useIsOnline } from '@/services/offline';
import { OfflineEmptyState } from '@/components/ui/OfflineEmptyState';
import { useSearch } from '@/hooks/useSearch';
import { useAuthStore } from '@/stores/useAuthStore';
import { friendSearch, INVITE_MESSAGE } from '@/utils/findFriends';

export default function ExploreScreen() {
  const online = useIsOnline();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { width, columns } = useLayout();
  // Must match DestinationCard and TripGrid, which size themselves the same way.
  const gridItemWidth = columnWidth(width, columns);

  const { trips, tripsLoading, tripsFailed, refetchTrips, suggestions, suggestionsLoading } = useExplore();

  // Find friends (owner, 2026-12-11): people only, right where Explore starts — typing swaps the page for results.
  const [friendQuery, setFriendQuery] = useState('');
  const selfUid = useAuthStore((st) => st.user?.uid ?? null);
  const { users: foundUsers, isSearching } = useSearch(friendQuery);
  const found = friendSearch(friendQuery, isSearching, foundUsers, selfUid);
  const searchingFriends = found.state !== 'idle';
  const handleClearFriends = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setFriendQuery('');
  }, []);
  const handleInvite = useCallback(() => {
    Share.share({ message: INVITE_MESSAGE }).catch(() => {});
  }, []);

  const { destinations, isLoading: destinationsLoading, isError: destinationsFailed, refetch: refetchDestinations } = useDestinations();
  const retryLoad = useCallback(() => {
    if (tripsFailed) refetchTrips();
    if (destinationsFailed) refetchDestinations();
  }, [tripsFailed, destinationsFailed, refetchTrips, refetchDestinations]);
  const [region, setRegion] = useState<RegionChip>('all');
  const [vibe, setVibe] = useState<VibeChip>('all');
  const shown = useMemo(() => filterDestinations(destinations, region, vibe), [destinations, region, vibe]);

  // The grid springs in again whenever the filter changes.
  const gridAnim = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    gridAnim.setValue(0);
    Animated.spring(gridAnim, { toValue: 1, tension: 65, friction: 11, useNativeDriver: true }).start();
  }, [region, vibe, gridAnim]);

  // Destination-level photo fallback for coverless trip cards: placeId → a
  // sibling trip's persisted coverImageUrl. Built entirely from trips already
  // in memory — zero Places calls, zero extra reads.
  const destinationPhotos = useMemo(() => {
    const map = new Map<string, string>();
    for (const trip of trips) {
      const placeId = trip.destination.placeId;
      if (placeId && trip.coverImageUrl && !map.has(placeId)) {
        map.set(placeId, trip.coverImageUrl);
      }
    }
    return map;
  }, [trips]);

  const { data: authorProfiles = {} } = useAuthorProfiles(trips.map((t) => t.authorUid));

  const latestTripsShowGooglePhotos = useMemo(
    () =>
      trips.some(
        (t) =>
          t.coverImageUrl ||
          (t.destination.placeId && destinationPhotos.has(t.destination.placeId)),
      ),
    [trips, destinationPhotos],
  );

  const handleTripPress = useCallback((tripId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/trip/${tripId}`);
  }, [router]);

  const handleDestinationPress = useCallback((slug: string) => {
    router.push(`/destination/${slug}`);
  }, [router]);

  const handleClearFilters = useCallback(() => {
    setRegion('all');
    setVibe('all');
  }, []);

  const handleCreateTrip = useCallback(() => {
    router.push('/trip/new');
  }, [router]);

  // Offline (spec 2026-10-19 §3): nothing saved for this screen, so say so instead of spinning.
  if (!online && trips.length === 0 && destinations.length === 0) return <OfflineEmptyState title="Connect to explore" description="Your trips and wallet still work offline." />;

  return (
    <ScreenEntrance>
    <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <ScrollView
        showsVerticalScrollIndicator={false}
        keyboardDismissMode="on-drag"
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.scrollContent,
          { paddingTop: insets.top + Spacing['4'] },
        ]}
      >
        {/* ── Header ── */}
        <View style={styles.header}>
          <View style={styles.headerTopRow}>
            <View style={styles.titleRow}>
              <ScreenHeaderStar />
              <Text style={[styles.title, { color: colors.text.primary }]}>
                Explore
              </Text>
            </View>
          </View>
          <View style={[styles.friendField, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }]}>
            <UserPlus size={18} color={colors.text.tertiary} weight="bold" />
            <TextInput
              value={friendQuery}
              onChangeText={setFriendQuery}
              placeholder="Find friends by name or @username"
              placeholderTextColor={colors.text.tertiary}
              style={[styles.friendInput, { color: colors.text.primary }]}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              clearButtonMode="never"
              accessibilityLabel="Find friends by name or username"
            />
            {friendQuery ? (
              <TouchableOpacity onPress={handleClearFriends} style={styles.friendClear} accessibilityRole="button" accessibilityLabel="Clear search">
                <X size={16} color={colors.text.secondary} weight="bold" />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {searchingFriends ? (
          <View style={styles.friendResults}>
            {found.state === 'typing' ? (
              <Text style={[styles.friendHint, { color: colors.text.tertiary }]}>Keep typing…</Text>
            ) : found.state === 'loading' ? (
              <ActivityIndicator color={colors.text.tertiary} style={{ marginTop: Spacing['6'] }} />
            ) : found.state === 'empty' ? (
              <EmptyState
                icon={UsersThree}
                title="No one by that name yet"
                description="Invite them to Supernova and plan your next trip together."
                actionLabel="Invite friends"
                onAction={handleInvite}
                actionHaptic="light"
                size="sm"
              />
            ) : (
              found.people.map((user) => <UserSuggestion key={user.uid} user={user} />)
            )}
          </View>
        ) : (<>

        {/* ── From travelers: the feed's photos and videos (spec 2026-10-29) ── */}
        <FromTravelersRow />

        {/* ── Destinations ──
            The editorial catalog, filtered by one region and one vibe. Hidden
            only if the catalog itself is empty (never seeded / offline), so
            the screen falls back to Latest trips alone. */}
        {(destinationsLoading || destinations.length > 0) && (
          <View style={styles.section}>
            <View style={styles.chipRows}>
              <FilterChips items={REGION_CHIPS} selected={region} onSelect={setRegion} label="Region" />
              <FilterChips items={VIBE_CHIPS} selected={vibe} onSelect={setVibe} label="Vibe" />
            </View>
            {destinationsLoading ? (
              <View style={styles.tripGridSkeleton}>
                {[0, 1, 2, 3].map((i) => (
                  <SkeletonCard key={i} width={gridItemWidth} height={Math.round(gridItemWidth * 1.3)} radius={BorderRadius.xl} />
                ))}
              </View>
            ) : shown.length === 0 ? (
              <EmptyState
                icon={Compass}
                title="No destinations match yet"
                description="We're adding places every week. Try another region or vibe."
                actionLabel="Clear filters"
                onAction={handleClearFilters}
                actionHaptic="light"
              />
            ) : (
              <Animated.View
                style={[
                  styles.destinationGrid,
                  { opacity: gridAnim, transform: [{ translateY: gridAnim.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }] },
                ]}
              >
                {shown.map((d) => (
                  <DestinationCard key={d.slug} destination={d} onPress={handleDestinationPress} />
                ))}
              </Animated.View>
            )}
            {shown.some((d) => d.coverImageUrl) && (
              <Text style={[styles.attribution, { color: colors.text.tertiary }]}>
                Powered by Google
              </Text>
            )}
          </View>
        )}

        {/* ── Latest trips ── */}
        <View style={styles.section}>
          <Text style={[styles.sectionTitle, { color: colors.text.secondary }]}>
            Latest trips
          </Text>

          {tripsLoading ? (
            <View style={styles.tripGridSkeleton}>
              {[0, 1, 2, 3].map((i) => (
                <SkeletonCard key={i} width={gridItemWidth} height={160} radius={BorderRadius.xl} />
              ))}
            </View>
          ) : tripsFailed && trips.length === 0 ? (
            <LoadErrorState title="Couldn't load trips" onRetry={retryLoad} />
          ) : trips.length === 0 ? (
            /* Lives here rather than as a ListEmptyComponent inside TripGrid:
               components/profile/TripsGrid wraps that same grid for
               app/user/[uid], where "Create a trip" would be the wrong
               invitation on someone else's profile. */
            <EmptyState
              icon={MapTrifold}
              title="Be the first to share a trip"
              description="Set a trip to public and it shows up here for other travelers to discover."
              actionLabel="Create a trip"
              onAction={handleCreateTrip}
              actionHaptic="light"
            />
          ) : (
            <>
              <TripGrid
                trips={trips}
                onTripPress={handleTripPress}
                destinationPhotos={destinationPhotos}
                authorProfiles={authorProfiles}
              />
              {latestTripsShowGooglePhotos && (
                <Text style={[styles.attribution, { color: colors.text.tertiary }]}>
                  Powered by Google
                </Text>
              )}
            </>
          )}
        </View>

        {/* ── People to Follow ── */}
        {(suggestionsLoading || suggestions.length > 0) && (
          <View style={[styles.section, styles.peopleSection]}>
            <Text style={[styles.sectionTitle, styles.sectionTitleInset, { color: colors.text.secondary }]}>
              People to follow
            </Text>

            {suggestionsLoading ? (
              <View style={{ gap: Spacing['4'] }}>
                {[0, 1, 2].map((i) => (
                  <SkeletonListRow key={i} />
                ))}
              </View>
            ) : (
              suggestions.map((user) => (
                <UserSuggestion key={user.uid} user={user} />
              ))
            )}
          </View>
        )}

        </>)}

        {/* Bottom spacing for tab bar */}
        <View style={styles.bottomPad} />
      </ScrollView>
    </View>
    </ScreenEntrance>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: Spacing['6'],
  },
  header: {
    paddingHorizontal: Spacing['6'],
    marginBottom: Spacing['6'],
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Spacing['1'],
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing['2'],
  },
  title: {
    fontSize: FontSize['2xl'],
    fontWeight: FontWeight.semiBold,
    letterSpacing: -0.02 * FontSize['2xl'],
  },
  friendField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing['3'],
    marginTop: Spacing['4'],
    paddingLeft: Spacing['4'],
    borderRadius: BorderRadius.full,
    borderWidth: StyleSheet.hairlineWidth,
    minHeight: 48,
  },
  friendInput: { flex: 1, fontSize: FontSize.base, paddingVertical: Spacing['3'] },
  friendClear: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  friendResults: { paddingHorizontal: Spacing['6'], gap: Spacing['4'], marginBottom: Spacing['6'] },
  friendHint: { fontSize: FontSize.sm, marginTop: Spacing['2'] },
  section: {
    marginBottom: Spacing['6'],
  },
  sectionTitle: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semiBold,
    letterSpacing: 1,
    textTransform: 'uppercase',
    marginBottom: Spacing['3'],
    paddingHorizontal: Spacing['6'],
  },
  chipRows: {
    gap: Spacing['2'],
    marginBottom: Spacing['4'],
  },
  destinationGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: Spacing['6'],
    gap: Spacing['3'],
  },
  attribution: {
    fontSize: FontSize.xs,
    paddingHorizontal: Spacing['6'],
    marginTop: Spacing['2'],
  },
  peopleSection: {
    paddingHorizontal: Spacing['6'],
    // Left-aligned with the headings, but stops before a follow row stretches
    // across an iPad. No iPhone reaches it.
    maxWidth: 640,
  },
  // The section already insets its content; without this the title was
  // indented twice as far as every other section title.
  sectionTitleInset: {
    paddingHorizontal: 0,
  },
  tripGridSkeleton: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: Spacing['6'],
    gap: Spacing['3'],
  },
  bottomPad: {
    height: 100,
  },
});
