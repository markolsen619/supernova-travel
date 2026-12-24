import { useState, useCallback, useEffect, useMemo } from 'react';
import { gridImageUrl } from '@/utils/postImages';
import {
  View,
  Text,
  Image,
  StyleSheet,
  TouchableOpacity,
  Platform,
} from 'react-native';
import { AmbassadorBadge } from '@/components/profile/AmbassadorBadge';
import { FlashList } from '@shopify/flash-list';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { collection, getDocs, query, where, orderBy, limit } from 'firebase/firestore';
import { useQuery } from '@tanstack/react-query';
import {
  Wallet,
  Gift,
  Gear,
  PencilSimple,
  MapTrifold,
  BookmarkSimple,
  SquaresFour,
  Compass,
  Play,
} from 'phosphor-react-native';
import { excludeTripShares } from '@/utils/posts';
import { useTheme } from '@/hooks/useTheme';
import { useLayout } from '@/hooks/useLayout';
import { galleryCellWidth } from '@/utils/layout';
import { ScreenHeaderStar } from '@/components/ui/ScreenHeaderStar';
import { useAuthStore } from '@/stores/useAuthStore';
import { useUserStore } from '@/stores/useUserStore';
import { useOwnAndJoinedTrips } from '@/hooks/useTripList';
import { isJoinedTrip, joinedTripOwners } from '@/utils/joinedTrips';
import { useTripCoverResolver } from '@/hooks/useTripCoverResolver';
import { useAuthorProfiles } from '@/hooks/useAuthorProfiles';
import { db } from '@/services/firebase';
import { Avatar } from '@/components/ui/Avatar';
import { ProPill } from '@/components/profile/ProPill';
import { EmptyState } from '@/components/ui/EmptyState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { ScreenEntrance } from '@/components/ui/ScreenEntrance';
import { TripCard } from '@/components/trip/TripCard';
import { InviteButton } from '@/components/trip/InviteButton';
import { EditProfileSheet } from '@/components/profile/EditProfileSheet';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';
import { Trip, TripStatus } from '@/types';
import { displayStatus, toDateOrNull } from '@/utils/tripStatus';
import { beenThereSummary } from '@/utils/beenThere';
import { pastTripsSupported } from '@/utils/pastTrip';
import { hasTripThisYear } from '@/utils/yearInTravel';
import { profileTripOrder } from '@/utils/homeState';
import { WishlistGrid } from '@/components/wishlist/WishlistGrid';

const canAddPast = pastTripsSupported(Platform.OS);

type ProfileTab = 'Trips' | 'Posts' | 'Saved';
type TripFilter = 'Upcoming' | 'Current' | 'Past';
/** The Trips tab's views: the three trip lists and the private Wish list (spec 2026-11-06). */
type TripsView = TripFilter | 'Wish list';

const TRIP_STATUS_MAP: Record<TripFilter, TripStatus> = {
  Upcoming: 'planning',
  Current: 'active',
  Past: 'completed',
};

const EMPTY_COPY: Record<TripFilter, { title: string; description: string }> = {
  Upcoming: { title: 'No upcoming trips', description: 'Plan your next adventure.' },
  Current: { title: 'No active trips', description: "Trips you're on now will show up here." },
  Past: pastTripsSupported(Platform.OS)
    ? { title: "Add a trip you've taken", description: 'Turn your photos into a trip' }
    : { title: 'No completed trips yet', description: 'Your travel history will appear here.' },
};

interface PostDoc {
  id: string;
  mediaUrl?: string;
  thumbnailUrl?: string | null;
  mediaType?: string;
  caption?: string;
}

async function fetchUserPosts(uid: string): Promise<PostDoc[]> {
  const q = query(
    collection(db, 'posts'),
    where('authorUid', '==', uid),
    orderBy('createdAt', 'desc'),
    limit(60),
  );
  const snap = await getDocs(q);
  const posts = snap.docs.map((d) => ({ id: d.id, ...d.data() } as PostDoc));
  return excludeTripShares(posts);
}

/** Saved entries are trip snapshots, or post-shaped records (feed bookmarks)
 * carrying savedType/postId — see hooks/useSavePost.ts. */
type SavedItem = Trip & { savedType?: 'post'; postId?: string };

async function fetchSavedTrips(uid: string): Promise<SavedItem[]> {
  const snap = await getDocs(collection(db, 'users', uid, 'savedTrips'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() } as SavedItem));
}

export default function ProfileScreen() {
  return (
    <ScreenEntrance>
      <ProfileScreenContent />
    </ScreenEntrance>
  );
}

function ProfileScreenContent() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const { user, tier } = useAuthStore();
  const { profile } = useUserStore();
  const { width, galleryColumns, cardListColumns } = useLayout();
  const postCell = galleryCellWidth(width, galleryColumns);

  const [activeTab, setActiveTab] = useState<ProfileTab>('Trips');
  const [tripFilter, setTripFilter] = useState<TripsView>('Upcoming');
  const [editSheetVisible, setEditSheetVisible] = useState(false);

  const uid = user?.uid ?? null;
  const fullName = profile?.fullName ?? user?.displayName ?? 'Explorer';
  const username = profile?.username ?? '';

  // Your trips plus the ones you joined (accepted invites) — a joined trip
  // used to appear nowhere but its invite notification.
  const { data: allTrips = [], isLoading: tripsLoading, refetch: refetchTrips } = useOwnAndJoinedTrips(uid);
  const { data: joinedOwners = {} } = useAuthorProfiles(uid ? joinedTripOwners(allTrips, uid) : []);
  // Year in Travel (spec 2026-11-01): a row once a trip has started this year.
  const thisYear = new Date().getFullYear();
  const showYearRow = useMemo(
    () => hasTripThisYear(allTrips.map((t) => ({ startDate: toDateOrNull(t.startDate), endDate: toDateOrNull(t.endDate) })), new Date()),
    [allTrips],
  );

  // TanStack's staleTime keeps this list from refetching on every tab
  // switch — right, most of the time. But the cover/author backfill below
  // writes in the background, and a 2-minute-stale list would sit there
  // looking unfixed until that window lapses. Refetching on focus (not on
  // every render) means returning to this tab always shows the latest,
  // without turning every mount into a network call.
  useFocusEffect(
    useCallback(() => {
      refetchTrips();
    }, [refetchTrips]),
  );

  // Backfill missing cover photos AND missing destination bounds across every
  // one of your trips (Upcoming/Current/Past alike), not just the one you
  // happen to open. Trips you joined are someone else's and are skipped —
  // this must never write to another person's trip. The loop guard below only
  // skips a trip once BOTH are already resolved: a trip with a cover but no
  // bounds (or vice versa) must still reach resolveCover, which backfills
  // each independently. Sequential, not parallel: courteous to the Places
  // API budget the same way the trip map's "Locate all" is, just without a
  // confirmation prompt since this is a silent, one-time backfill identical
  // in spirit to the one that already ran on trip-detail open.
  const { resolveCover } = useTripCoverResolver();
  useEffect(() => {
    let cancelled = false;
    (async () => {
      for (const trip of allTrips) {
        if (cancelled) return;
        if (!uid || isJoinedTrip(trip, uid)) continue;
        if (trip.coverImageUrl !== null && trip.destination.bounds !== null) continue;
        await resolveCover(trip, true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [allTrips, resolveCover, uid]);
  const listFilter: TripFilter = tripFilter === 'Wish list' ? 'Upcoming' : tripFilter;
  const filteredTrips = tripFilter === 'Wish list' ? [] : profileTripOrder(listFilter, allTrips.filter(
    (t) => displayStatus({ status: t.status, startDate: toDateOrNull(t.startDate), endDate: toDateOrNull(t.endDate) }, new Date()) === TRIP_STATUS_MAP[listFilter],
  ));

  const { data: posts = [], isLoading: postsLoading } = useQuery({
    queryKey: ['userPosts', uid],
    queryFn: () => fetchUserPosts(uid!),
    enabled: !!uid && activeTab === 'Posts',
    staleTime: 2 * 60 * 1000,
  });

  const { data: savedTrips = [], isLoading: savedLoading } = useQuery({
    queryKey: ['savedTrips', uid],
    queryFn: () => fetchSavedTrips(uid!),
    enabled: !!uid && activeTab === 'Saved',
    staleTime: 2 * 60 * 1000,
  });
  // Saved trips can belong to anyone (post-shaped bookmarks carry no
  // authorUid at all — filtered out here) — one batched lookup instead of
  // a fetch per card.
  const { data: savedAuthorProfiles = {} } = useAuthorProfiles(
    savedTrips.map((t) => t.authorUid).filter((id): id is string => !!id),
  );

  const handleTabPress = useCallback((tab: ProfileTab) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setActiveTab(tab);
  }, []);

  const handleFilterPress = useCallback((filter: TripsView) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setTripFilter(filter);
  }, []);

  const handleSettings = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/settings');
  }, []);

  const handleWallet = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/(wallet)');
  }, []);
  // Referral program (2026-12-22): Invite friends — give a month, get a month.
  const handleInvite = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/invite' as Href);
  }, []);

  const handlePostPress = useCallback((postId: string) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/post/${postId}`);
  }, []);

  const openEditSheet = useCallback(() => {
    setEditSheetVisible(true);
  }, []);

  const closeEditSheet = useCallback(() => {
    setEditSheetVisible(false);
  }, []);

  // ── Header ──────────────────────────────────────────────────────────────────

  const headerComponent = (
    <>
      <View style={[styles.hero, { paddingTop: insets.top, backgroundColor: colors.background.primary }]}>
        {/* Top actions */}
        <View style={styles.heroActions}>
          <ScreenHeaderStar />
          <View style={styles.heroIconGroup}>
            <ProPill tier={tier} />
            <TouchableOpacity
              onPress={handleWallet}
              style={[styles.heroIconBtn, { backgroundColor: colors.background.card }]}
              activeOpacity={0.7}
              accessibilityLabel="Wallet"
            >
              <Wallet size={20} color={colors.text.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleInvite}
              style={[styles.heroIconBtn, { backgroundColor: colors.background.card }]}
              activeOpacity={0.7}
              accessibilityLabel="Invite friends"
            >
              <Gift size={20} color={colors.text.primary} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleSettings}
              style={[styles.heroIconBtn, { backgroundColor: colors.background.card }]}
              activeOpacity={0.7}
              accessibilityLabel="Settings"
            >
              <Gear size={20} color={colors.text.primary} />
            </TouchableOpacity>
          </View>
        </View>

        {/* Photo left (tap to edit profile and photo), counts right, name below (owner, 2026-10-30) */}
        <View style={styles.heroContent}>
          <View style={styles.heroTopRow}>
            <TouchableOpacity onPress={openEditSheet} activeOpacity={0.8} accessibilityRole="button" accessibilityLabel="Edit your profile and photo">
              <Avatar uri={profile?.avatarUrl ?? user?.photoURL} name={fullName} size="xl" />
              <View style={[styles.editBadge, { backgroundColor: colors.text.primary, borderColor: colors.background.primary }]}>
                <PencilSimple size={14} color={colors.background.primary} weight="bold" />
              </View>
            </TouchableOpacity>
            <View style={styles.statsRow}>
              {([
                { label: 'Followers', value: profile?.followersCount ?? 0, tab: 'followers' },
                { label: 'Following', value: profile?.followingCount ?? 0, tab: 'following' },
                // Trips you created — the same count others see on your profile.
                { label: 'Trips', value: uid ? allTrips.filter((t) => !isJoinedTrip(t, uid)).length : allTrips.length, tab: null },
              ] as const).map(({ label, value, tab }, i) => (
                <TouchableOpacity
                  key={label}
                  disabled={!tab || !uid}
                  onPress={() => {
                    if (!tab || !uid) return;
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    router.push({ pathname: '/connections/[uid]', params: { uid, tab } });
                  }}
                  accessibilityRole={tab ? 'button' : undefined}
                  accessibilityLabel={`${value} ${label.toLowerCase()}`}
                  style={[styles.stat, i > 0 && { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.background.cardBorder }]}
                >
                  <Text style={[styles.statValue, { color: colors.text.primary }]}>{value}</Text>
                  <Text style={[styles.statLabel, { color: colors.text.tertiary }]}>{label}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
          <Text style={[styles.heroName, { color: colors.text.primary }]}>{fullName}</Text>
          {profile?.ambassador ? <AmbassadorBadge /> : null}
          {username ? (
            <Text style={[styles.heroUsername, { color: colors.text.tertiary }]}>@{username}</Text>
          ) : null}
        </View>
      </View>

      {/* Tab bar */}
      <View style={[styles.tabBar, { borderBottomColor: colors.background.cardBorder }]}>
        {([
          { id: 'Trips' as ProfileTab, Icon: MapTrifold },
          { id: 'Posts' as ProfileTab, Icon: SquaresFour },
          { id: 'Saved' as ProfileTab, Icon: BookmarkSimple },
        ] as { id: ProfileTab; Icon: typeof MapTrifold }[]).map(({ id, Icon }) => (
          <TouchableOpacity
            key={id}
            onPress={() => handleTabPress(id)}
            style={styles.tabItem}
            activeOpacity={0.7}
            accessibilityLabel={`${id} tab`}
          >
            <Icon
              size={20}
              color={activeTab === id ? colors.brand.purple : colors.text.tertiary}
              weight={activeTab === id ? 'duotone' : 'regular'}
            />
            <Text
              style={[
                styles.tabLabel,
                { color: activeTab === id ? colors.brand.purple : colors.text.tertiary },
              ]}
            >
              {id}
            </Text>
            {activeTab === id && (
              <View style={[styles.tabIndicator, { backgroundColor: colors.brand.purple }]} />
            )}
          </TouchableOpacity>
        ))}
      </View>

      {/* Trips sub-filter */}
      {activeTab === 'Trips' && (
        <View style={styles.filterRow}>
          {(['Upcoming', 'Current', 'Past', 'Wish list'] as TripsView[]).map((f) => (
            <TouchableOpacity
              key={f}
              onPress={() => handleFilterPress(f)}
              hitSlop={{ top: 4, bottom: 4 }}
              style={[
                styles.filterChip,
                {
                  backgroundColor:
                    tripFilter === f ? `${colors.brand.purple}1F` : colors.background.sunken,
                },
              ]}
              activeOpacity={0.75}
              accessibilityLabel={f === 'Wish list' ? 'Your wish list' : `${f} trips`}
            >
              <Text
                style={[
                  styles.filterChipText,
                  { color: tripFilter === f ? colors.brand.purple : colors.text.secondary },
                ]}
              >
                {f}
              </Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {activeTab === 'Trips' && showYearRow ? (
        <TouchableOpacity
          onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); router.push(`/year/${thisYear}` as never); }}
          style={[styles.yearRow, { backgroundColor: colors.background.card }]}
          accessibilityRole="button"
          accessibilityLabel={`Your ${thisYear} in travel`}
        >
          <Text style={[styles.yearEyebrow, { color: colors.brand.purple }]}>{`YOUR ${thisYear} IN TRAVEL`}</Text>
          <Text style={[styles.yearTitle, { color: colors.text.primary }]}>See your year so far</Text>
        </TouchableOpacity>
      ) : null}
      {/* Past: how many trips and countries, and a way to add one from photos (past trips, 2026-10-25). */}
      {activeTab === 'Trips' && tripFilter === 'Past' && filteredTrips.length > 0 && canAddPast && (
        <View style={styles.beenThereRow}>
          <Text style={[styles.beenThereText, { color: colors.text.tertiary }]}>{beenThereSummary(filteredTrips).toUpperCase()}</Text>
          <TouchableOpacity onPress={() => router.push('/trip/past')} style={styles.beenThereAdd} accessibilityRole="button" accessibilityLabel="Add a trip you've taken">
            <Text style={[styles.beenThereAddText, { color: colors.brand.purple }]}>Add a trip</Text>
          </TouchableOpacity>
        </View>
      )}
    </>
  );

  // ── Content renderers ────────────────────────────────────────────────────────

  if (activeTab === 'Trips') {
    if (tripsLoading) {
      return (
        <View style={[styles.screen, { backgroundColor: colors.background.primary }]}>
          {headerComponent}
          <View style={styles.loadingWrap}>
            {[0, 1, 2].map((i) => (
              <SkeletonCard key={i} height={230} radius={BorderRadius.xl} style={{ marginBottom: Spacing['3'] }} />
            ))}
          </View>
        </View>
      );
    }

    if (tripFilter === 'Wish list') {
      return (
        <View style={[styles.screen, { backgroundColor: colors.background.primary }]}>
          <WishlistGrid header={headerComponent} />
          <EditProfileSheet visible={editSheetVisible} onClose={closeEditSheet} />
        </View>
      );
    }

    return (
      <View style={[styles.screen, { backgroundColor: colors.background.primary }]}>
        <FlashList
          key={`trips-${cardListColumns}`}
          data={filteredTrips}
          numColumns={cardListColumns}
          keyExtractor={(t) => t.id}
          contentContainerStyle={{ paddingHorizontal: Spacing['4'], paddingBottom: 100 }}
          ListHeaderComponent={headerComponent}
          ItemSeparatorComponent={() => <View style={{ height: Spacing['3'] }} />}
          ListEmptyComponent={
            <EmptyState
              icon={MapTrifold}
              title={EMPTY_COPY[listFilter].title}
              description={EMPTY_COPY[listFilter].description}
              actionLabel={tripFilter === 'Past' && canAddPast ? 'Add a trip' : 'Create a trip'}
              onAction={() => router.push(tripFilter === 'Past' && canAddPast ? '/trip/past' : '/trip/new')}
              actionHaptic="light"
            />
          }
          renderItem={({ item }) => (
            <View style={cardListColumns > 1 ? styles.cardCell : undefined}>
            <View>
            <TripCard
              trip={item}
              onPress={() => router.push(`/trip/${item.id}`)}
              // Yours, or a trip you joined — then its owner, so it's clear whose it is.
              author={
                uid && isJoinedTrip(item, uid)
                  ? (joinedOwners[item.authorUid] ?? undefined)
                  : { name: fullName, avatarUrl: profile?.avatarUrl ?? null }
              }
            />
            {/* Invite from the card (spec 2026-10-30) — not on trips you've already taken. */}
            {tripFilter !== 'Past' ? <InviteButton trip={item} style={styles.cardInvite} /> : null}
            </View>
            </View>
          )}
        />
        <EditProfileSheet visible={editSheetVisible} onClose={closeEditSheet} />
      </View>
    );
  }

  if (activeTab === 'Posts') {
    if (postsLoading) {
      return (
        <View style={[styles.screen, { backgroundColor: colors.background.primary }]}>
          {headerComponent}
          <View style={styles.postGridSkeleton}>
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <SkeletonCard key={i} width={postCell} height={postCell} radius={0} />
            ))}
          </View>
        </View>
      );
    }

    return (
      <View style={[styles.screen, { backgroundColor: colors.background.primary }]}>
        <FlashList
          data={posts}
          keyExtractor={(p) => p.id}
          numColumns={3}
          contentContainerStyle={{ paddingBottom: 100 }}
          ListHeaderComponent={headerComponent}
          ListEmptyComponent={
            <EmptyState
              icon={SquaresFour}
              title="No posts yet"
              description="Share your first travel moment."
              actionLabel="Share a moment"
              onAction={() => router.push('/add-to-feed')}
              actionHaptic="light"
            />
          }
          renderItem={({ item }) => (
            <TouchableOpacity
              style={[
                styles.postCell,
                { width: postCell, height: postCell, backgroundColor: colors.background.sunken },
              ]}
              onPress={() => handlePostPress(item.id)}
              accessibilityRole="button"
              accessibilityLabel={item.caption ? `Post: ${item.caption}` : 'Open post'}
              activeOpacity={0.85}
            >
              {gridImageUrl(item) ? (
                <>
                  <Image source={{ uri: gridImageUrl(item)! }} style={StyleSheet.absoluteFill} resizeMode="cover" />
                  {item.mediaType === 'video' ? (
                    <View style={styles.videoBadge} pointerEvents="none">
                      <Play size={14} color="#ffffff" weight="fill" />
                    </View>
                  ) : null}
                </>
              ) : (
                <View style={[StyleSheet.absoluteFill, styles.postCellFallback]}>
                  <SquaresFour size={20} color={colors.text.disabled} weight="duotone" />
                </View>
              )}
            </TouchableOpacity>
          )}
        />
        <EditProfileSheet visible={editSheetVisible} onClose={closeEditSheet} />
      </View>
    );
  }

  // Saved tab
  if (savedLoading) {
    return (
      <View style={[styles.screen, { backgroundColor: colors.background.primary }]}>
        {headerComponent}
        <View style={styles.loadingWrap}>
          {[0, 1, 2].map((i) => (
            <SkeletonCard key={i} height={230} radius={BorderRadius.xl} style={{ marginBottom: Spacing['3'] }} />
          ))}
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.screen, { backgroundColor: colors.background.primary }]}>
      <FlashList
        key={`saved-${cardListColumns}`}
        data={savedTrips}
        numColumns={cardListColumns}
        keyExtractor={(t) => t.id}
        contentContainerStyle={{ paddingHorizontal: Spacing['4'], paddingBottom: 100 }}
        ListHeaderComponent={headerComponent}
        ItemSeparatorComponent={() => <View style={{ height: Spacing['3'] }} />}
        ListEmptyComponent={
          <EmptyState
            icon={BookmarkSimple}
            title="No saved trips"
            description="Save trips from your feed to find them here."
            actionLabel="Explore trips"
            actionIcon={Compass}
            onAction={() => router.navigate('/(tabs)/explore')}
            actionHaptic="light"
          />
        }
        renderItem={({ item }) => (
          <View style={cardListColumns > 1 ? styles.cardCell : undefined}>
          <TripCard
            trip={item}
            onPress={() =>
              router.push(
                item.savedType === 'post' && item.postId
                  ? `/post/${item.postId}`
                  : `/trip/${item.id}`,
              )
            }
            author={savedAuthorProfiles[item.authorUid] ?? null}
          />
          </View>
        )}
      />
      <EditProfileSheet visible={editSheetVisible} onClose={closeEditSheet} />
    </View>
  );
}

const styles = StyleSheet.create({
  yearRow: { marginHorizontal: 20, marginBottom: 12, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 12, minHeight: 56, justifyContent: 'center', gap: 2 },
  yearEyebrow: { fontSize: 11, fontWeight: '600', letterSpacing: 1 },
  yearTitle: { fontSize: 15, fontWeight: '600' },
  // Below the card's own status badge (TripCard statusBadge, top-right).
  cardInvite: { top: 40, right: 8 },
  beenThereRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing['1'], paddingBottom: Spacing['2'] },
  beenThereText: { fontSize: 11, fontWeight: '500', letterSpacing: 0.9 },
  beenThereAdd: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing['2'] },
  beenThereAddText: { fontSize: 13, fontWeight: '500' },
  // Gutter between trip cards when the list has more than one column (iPad).
  cardCell: {
    flex: 1,
    marginHorizontal: Spacing['1'] + 2,
  },
  screen: { flex: 1 },

  hero: {
    paddingBottom: Spacing['5'],
  },
  heroActions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: Spacing['5'],
    paddingVertical: Spacing['3'],
  },
  heroIconBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroIconGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing['2'],
  },

  heroContent: {
    paddingHorizontal: Spacing['5'],
    paddingTop: Spacing['2'],
    paddingBottom: Spacing['3'],
  },
  heroTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing['4'],
  },
  editBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 30,
    height: 30,
    borderRadius: 15,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroName: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semiBold,
    letterSpacing: -0.02 * FontSize.xl,
    marginTop: Spacing['3'],
  },
  heroUsername: {
    fontSize: FontSize.sm,
    marginBottom: Spacing['2'],
  },

  statsRow: {
    flex: 1,
    flexDirection: 'row',
  },
  stat: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: Spacing['2'],
  },
  statValue: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.semiBold,
  },
  statLabel: {
    fontSize: FontSize.xs,
    marginTop: 2,
  },


  tabBar: {
    flexDirection: 'row',
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: Spacing['3'],
    gap: 4,
    position: 'relative',
    minHeight: 44,
  },
  tabLabel: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.medium,
  },
  tabIndicator: {
    position: 'absolute',
    bottom: 0,
    left: '15%',
    right: '15%',
    height: 2,
    borderRadius: 1,
  },

  filterRow: {
    flexDirection: 'row',
    gap: Spacing['2'],
    paddingHorizontal: Spacing['4'],
    paddingVertical: Spacing['3'],
  },
  filterChip: {
    paddingHorizontal: Spacing['4'],
    paddingVertical: Spacing['2'],
    borderRadius: BorderRadius.full,
    minHeight: 36,
    justifyContent: 'center',
  },
  filterChipText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },

  loadingWrap: {
    paddingHorizontal: Spacing['4'],
    paddingTop: Spacing['3'],
  },

  postGridSkeleton: {
    flexDirection: 'row',
    flexWrap: 'wrap',
  },

  postCell: {
    overflow: 'hidden',
  },
  videoBadge: {
    position: 'absolute',
    top: 6,
    right: 6,
    padding: 3,
    borderRadius: 6,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  postCellFallback: {
    alignItems: 'center',
    justifyContent: 'center',
  },
});
