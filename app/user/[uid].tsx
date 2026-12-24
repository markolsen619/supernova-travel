/**
 * app/user/[uid].tsx
 *
 * Full-screen public profile for any user.
 * Navigated to via router.push('/user/<uid>') — not part of the tab bar.
 */

import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { AmbassadorBadge } from '@/components/profile/AmbassadorBadge';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLocalSearchParams, router } from 'expo-router';
import { MapPin, Bag, ArrowLeft, UserCircle, ChatCircleDots, DotsThree, Prohibit, LockSimple, Suitcase } from 'phosphor-react-native';
import { useFollowRequest } from '@/hooks/useFollowRequests';
import { isPrivateAccount, profileAccess, followButtonState, profileTripsEmpty } from '@/utils/privacy';
import * as Haptics from 'expo-haptics';

import { useTheme } from '@/hooks/useTheme';
import { usePublicProfile } from '@/hooks/usePublicProfile';
import { useFollow } from '@/hooks/useFollow';
import { useProfileTrips } from '@/hooks/useTripList';
import { useIsFriend } from '@/hooks/useIsFriend';
import { useCreateDmThread } from '@/hooks/useDmThreads';
import { Avatar } from '@/components/ui/Avatar';
import { Button } from '@/components/ui/Button';
import { EmptyState } from '@/components/ui/EmptyState';
import { FAILURE_HELP } from '@/utils/mutationFailure';
import { SkeletonBlock, SkeletonText } from '@/components/ui/Skeleton';
import { PostsGrid } from '@/components/profile/PostsGrid';
import { TripsGrid } from '@/components/profile/TripsGrid';
import { SavedGrid } from '@/components/profile/SavedGrid';
import { EditProfileSheet } from '@/components/profile/EditProfileSheet';
import { useContentActions } from '@/components/moderation/useContentActions';
import { useModeration } from '@/hooks/useModeration';
import { contentKey, filterVisible } from '@/utils/moderation';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';
import { useIsOnline } from '@/services/offline';
import { OfflineEmptyState } from '@/components/ui/OfflineEmptyState';

type ProfileTab = 'Posts' | 'Trips' | 'Saved';
const PROFILE_TABS: ProfileTab[] = ['Posts', 'Trips', 'Saved'];

export default function UserProfileScreen() {
  const online = useIsOnline();
  const { uid } = useLocalSearchParams<{ uid: string }>();
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();

  const { profile, isLoading, isFollowing, isOwnProfile } = usePublicProfile(uid ?? null);
  const { follow, unfollow } = useFollow(uid ?? '');
  const { data: trips = [], isLoading: tripsLoading } = useProfileTrips(uid ?? null, { isOwnProfile, viewerFollows: isFollowing });
  const { data: isFriend = false } = useIsFriend(uid ?? null);
  const createThread = useCreateDmThread();

  const moderation = useModeration();
  const { openActions, reportSheet, unblock } = useContentActions();
  const moreRef = useRef<View>(null);
  const isBlocked = !!uid && moderation.blockedUids.has(uid);

  const [activeProfileTab, setActiveProfileTab] = useState<ProfileTab>('Trips');
  const [editVisible, setEditVisible] = useState(false);

  // Own profile sees everything. Anyone else sees public trips, plus
  // followers-only ones once they follow — useProfileTrips already asked for
  // exactly those; this keeps the screen honest if the follow state changes
  // before the refetch lands, and applies blocks and reports.
  const publicTrips = useMemo(
    () =>
      isOwnProfile
        ? trips
        : filterVisible(
            trips.filter((t) => t.visibility === 'public' || (isFollowing && t.visibility === 'followers')),
            moderation,
            (t) => ({ authorUid: t.authorUid, key: contentKey({ type: 'trip', id: t.id }), moderationHidden: t.moderationHidden }),
          ),
    [isOwnProfile, isFollowing, trips, moderation],
  );

  // Every trip on this screen belongs to this one profile — no batch lookup
  // needed, just this already-loaded profile keyed by its own uid.
  const authorProfiles = useMemo(
    () => (uid && profile ? { [uid]: { name: profile.fullName, avatarUrl: profile.avatarUrl } } : {}),
    [uid, profile],
  );

  // No manual haptic here — Button's variant="primary" default (medium)
  // covers it; a second call here would double-buzz.
  const handleFollow = useCallback(() => {
    follow.mutate(undefined, { onError: () => Alert.alert("Couldn't follow them", FAILURE_HELP) });
  }, [follow]);

  // ── Private accounts ──
  // Non-followers see who this is and a request button, nothing more.
  const targetPrivate = isPrivateAccount(profile);
  const locked = profileAccess({
    viewerUid: isOwnProfile ? (uid ?? '') : 'viewer',
    ownerUid: uid ?? '',
    isPrivate: targetPrivate,
    viewerFollows: isFollowing,
  }) === 'locked';
  const { hasRequested, request, cancel } = useFollowRequest(uid ?? '', targetPrivate);
  const followState = followButtonState({ isSelf: isOwnProfile, isFollowing, hasRequested, targetPrivate });
  const handleRequest = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    request().catch(() => Alert.alert("We couldn't send your request", 'Check your connection and try again.'));
  }, [request]);
  const handleCancelRequest = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    cancel().catch(() => Alert.alert("We couldn't cancel your request", 'Check your connection and try again.'));
  }, [cancel]);

  const handleUnfollow = useCallback(() => {
    unfollow.mutate();
  }, [unfollow]);

  const handleMessage = useCallback(() => {
    if (!uid) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    createThread.mutate([uid], {
      onSuccess: (result) => router.push(`/messages/${result.threadId}`),
      onError: () => Alert.alert("Couldn't start that conversation", FAILURE_HELP),
    });
  }, [uid, createThread]);

  const handleEditProfileOpen = useCallback(() => {
    setEditVisible(true);
  }, []);

  const handleEditProfileClose = useCallback(() => {
    setEditVisible(false);
  }, []);

  const handleWalletPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/(wallet)');
  }, []);

  const handleTripPress = useCallback(
    (id: string) => {
      router.push(`/trip/${id}`);
    },
    [],
  );

  const handleMore = useCallback(() => {
    if (!uid || !profile) return;
    openActions({
      target: { type: 'user', id: uid, ownerUid: uid },
      ownerName: profile.fullName || `@${profile.username}`,
      anchor: moreRef,
    });
  }, [uid, profile, openActions]);

  const handleUnblock = useCallback(() => {
    if (!uid || !profile) return;
    unblock(uid, profile.fullName || `@${profile.username}`);
  }, [uid, profile, unblock]);

  const handleBack = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.back();
  }, []);

  const handleTabPress = useCallback((tab: ProfileTab) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setActiveProfileTab(tab);
  }, []);

  // ── Loading state — mirrors the loaded layout so nothing jumps ────────────
  // Offline (spec 2026-10-19 §3): nothing saved for this screen, so say so instead of spinning.
  if (!online && !profile) return <OfflineEmptyState title="Connect to see this profile" description="Your trips and wallet still work offline." />;

  if (isLoading) {
    return (
      <View style={[styles.root, { backgroundColor: colors.background.primary }]}>
        <View style={[styles.skeletonWrap, { paddingTop: insets.top + Spacing['12'] }]}>
          <SkeletonBlock width={88} height={88} radius={44} />
          <SkeletonText width="50%" size="lg" style={{ marginTop: Spacing['4'] }} />
          <SkeletonText width="30%" size="sm" style={{ marginTop: Spacing['2'] }} />
          <SkeletonBlock width="100%" height={64} radius={BorderRadius.lg} style={{ marginTop: Spacing['6'] }} />
        </View>
      </View>
    );
  }

  // ── Not found state ───────────────────────────────────────────────────────
  if (!profile) {
    return (
      <View style={[styles.rootCentered, { backgroundColor: colors.background.primary }]}>
        <EmptyState
          icon={UserCircle}
          title="This profile isn't available"
          description="The account may have been removed or the link is out of date."
          actionLabel="Go back"
          onAction={() => router.back()}
          actionHaptic="light"
        />
      </View>
    );
  }

  // ── Blocked state ─────────────────────────────────────────────────────────
  if (isBlocked) {
    return (
      <View style={[styles.rootCentered, { backgroundColor: colors.background.primary }]}>
        <EmptyState
          icon={Prohibit}
          title={`You blocked ${profile.fullName || `@${profile.username}`}`}
          description="They can't follow you, message you, or comment on your posts, and you won't see anything they share."
          actionLabel="Go back"
          onAction={handleBack}
          actionHaptic="none"
          secondaryLabel="Unblock"
          onSecondary={handleUnblock}
        />
      </View>
    );
  }

  // ── Full profile ──────────────────────────────────────────────────────────
  return (
    <View style={[styles.root, { backgroundColor: colors.background.primary }]}>
      {/* Back button row — outside ScrollView so it stays fixed */}
      <View style={[styles.backRow, { paddingTop: insets.top + Spacing['2'] }]}>
        <TouchableOpacity
          onPress={handleBack}
          hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          style={styles.backBtn}
        >
          <ArrowLeft size={20} color={colors.text.primary} weight="regular" />
        </TouchableOpacity>
        {isOwnProfile ? (
          <View style={styles.backSpacer} />
        ) : (
          <TouchableOpacity
            ref={moreRef}
            onPress={handleMore}
            accessibilityRole="button"
            accessibilityLabel="More options for this account"
            style={styles.moreBtn}
          >
            <DotsThree size={22} color={colors.text.primary} weight="bold" />
          </TouchableOpacity>
        )}
      </View>

      {/* Scrollable body */}
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.scrollContent}
      >
        {/* Avatar + name block */}
        <View style={styles.avatarBlock}>
          <Avatar uri={profile.avatarUrl} name={profile.fullName} size="xl" />

          <Text
            style={[
              styles.displayName,
              { color: colors.text.primary },
            ]}
          >
            {profile.fullName}
          </Text>
          {profile.ambassador ? <AmbassadorBadge /> : null}

          <Text style={{ color: colors.text.tertiary, fontSize: FontSize.sm }}>
            @{profile.username}
          </Text>

          {!!profile.bio && (
            <Text
              style={[styles.bio, { color: colors.text.secondary }]}
              numberOfLines={3}
            >
              {profile.bio}
            </Text>
          )}

          {!!profile.location && (
            <View style={[styles.locationRow, { marginTop: Spacing['1'] }]}>
              <MapPin size={12} color={colors.text.tertiary} weight="bold" />
              <Text style={{ color: colors.text.tertiary, fontSize: FontSize.xs }}>
                {profile.location}
              </Text>
            </View>
          )}
        </View>

        {/* Stats row */}
        <View style={styles.statsRow}>
          <View style={styles.statItem}>
            <Text style={[styles.statNumber, { color: colors.text.primary }]}>
              {profile.tripsCount}
            </Text>
            <Text style={{ color: colors.text.tertiary, fontSize: FontSize.xs }}>
              Trips
            </Text>
          </View>

          <View style={[styles.statDivider, { backgroundColor: colors.background.cardBorder }]} />

          <TouchableOpacity
            style={styles.statItem}
            // A private account's lists are for its followers.
            disabled={locked}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push({ pathname: '/connections/[uid]', params: { uid: profile.uid, tab: 'followers' } });
            }}
            accessibilityRole="button"
            accessibilityLabel={`${profile.followersCount} followers`}
          >
            <Text style={[styles.statNumber, { color: colors.text.primary }]}>
              {profile.followersCount}
            </Text>
            <Text style={{ color: colors.text.tertiary, fontSize: FontSize.xs }}>
              Followers
            </Text>
          </TouchableOpacity>

          <View style={[styles.statDivider, { backgroundColor: colors.background.cardBorder }]} />

          <TouchableOpacity
            style={styles.statItem}
            // A private account's lists are for its followers.
            disabled={locked}
            onPress={() => {
              Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
              router.push({ pathname: '/connections/[uid]', params: { uid: profile.uid, tab: 'following' } });
            }}
            accessibilityRole="button"
            accessibilityLabel={`${profile.followingCount} following`}
          >
            <Text style={[styles.statNumber, { color: colors.text.primary }]}>
              {profile.followingCount}
            </Text>
            <Text style={{ color: colors.text.tertiary, fontSize: FontSize.xs }}>
              Following
            </Text>
          </TouchableOpacity>
        </View>

        {/* Follow / Edit / Wallet buttons */}
        <View style={styles.actionRow}>
          {isOwnProfile ? (
            <View
              style={{
                flexDirection: 'row',
                gap: Spacing['3'],
                justifyContent: 'center',
              }}
            >
              <Button
                label="Edit profile"
                variant="secondary"
                size="md"
                onPress={handleEditProfileOpen}
              />
              <Button
                label="Wallet"
                variant="secondary"
                size="md"
                icon={Bag}
                onPress={handleWalletPress}
              />
            </View>
          ) : (
            <View style={{ flexDirection: 'row', gap: Spacing['3'], justifyContent: 'center' }}>
              {followState === 'following' ? (
                <Button label="Following" variant="secondary" size="md" onPress={handleUnfollow} />
              ) : followState === 'requested' ? (
                <Button label="Requested" variant="secondary" size="md" onPress={handleCancelRequest} haptic="none" />
              ) : followState === 'request' ? (
                <Button label="Request to follow" variant="primary" size="md" onPress={handleRequest} haptic="none" />
              ) : (
                <Button label="Follow" variant="primary" size="md" onPress={handleFollow} />
              )}
              {isFriend && (
                <Button label="Message" variant="secondary" size="md" icon={ChatCircleDots} onPress={handleMessage} />
              )}
            </View>
          )}
        </View>

        {locked ? (
          <View style={[styles.lockedCard, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }]}>
            <LockSimple size={28} color={colors.text.disabled} weight="duotone" />
            <Text style={[styles.lockedTitle, { color: colors.text.primary }]}>This account is private</Text>
            <Text style={[styles.lockedBody, { color: colors.text.secondary }]}>
              {`Follow ${profile?.fullName?.split(' ')[0] || 'them'} to see their trips and posts.`}
            </Text>
          </View>
        ) : (
        <>
        {/* Profile tab switcher */}
        <View style={styles.tabRow}>
          {PROFILE_TABS.map((tab) => (
            <TouchableOpacity
              key={tab}
              onPress={() => handleTabPress(tab)}
              style={[
                styles.tabPill,
                {
                  backgroundColor:
                    activeProfileTab === tab
                      ? colors.brand.purple + '33'
                      : colors.background.card,
                  borderColor:
                    activeProfileTab === tab
                      ? colors.brand.purple
                      : colors.background.cardBorder,
                },
              ]}
            >
              <Text
                style={[
                  styles.tabPillText,
                  {
                    color:
                      activeProfileTab === tab
                        ? colors.brand.purple
                        : colors.text.tertiary,
                  },
                ]}
              >
                {tab}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Tab content */}
        {activeProfileTab === 'Posts' && <PostsGrid uid={uid ?? ''} viewerFollows={isFollowing} />}
        {activeProfileTab === 'Trips' && (
          !isOwnProfile && followState !== 'self' && !tripsLoading && publicTrips.length === 0 ? (() => {
            // Nothing they can see: say why, and offer the follow that would show followers-only trips.
            const empty = profileTripsEmpty({ followState, firstName: profile.fullName?.split(' ')[0] ?? null });
            return (
              <EmptyState
                icon={Suitcase}
                title={empty.title}
                description={empty.description}
                actionLabel={empty.action === 'follow' ? 'Follow' : empty.action === 'request' ? 'Request to follow' : undefined}
                onAction={empty.action === 'follow' ? handleFollow : empty.action === 'request' ? handleRequest : undefined}
                actionHaptic={empty.action === 'request' ? 'none' : undefined}
                size="sm"
                style={{ marginTop: Spacing['6'] }}
              />
            );
          })() : (
            <TripsGrid trips={publicTrips} onTripPress={handleTripPress} authorProfiles={authorProfiles} />
          )
        )}
        {activeProfileTab === 'Saved' && <SavedGrid uid={uid ?? ''} />}
        </>
        )}
      </ScrollView>

      {/* Edit profile modal */}
      <EditProfileSheet visible={editVisible} onClose={handleEditProfileClose} />
      {reportSheet}
    </View>
  );
}

// ── Static styles ─────────────────────────────────────────────────────────────
const styles = StyleSheet.create({
  lockedCard: {
    marginHorizontal: Spacing['5'],
    marginTop: Spacing['4'],
    padding: Spacing['6'],
    borderRadius: BorderRadius.xl,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    gap: Spacing['2'],
  },
  lockedTitle: { fontSize: 17, fontWeight: FontWeight.semiBold, marginTop: Spacing['1'] },
  lockedBody: { fontSize: FontSize.sm, textAlign: 'center', lineHeight: FontSize.sm * 1.5 },
  root: {
    flex: 1,
  },
  rootCentered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeletonWrap: {
    alignItems: 'center',
    paddingHorizontal: Spacing['6'],
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
    paddingHorizontal: Spacing['4'],
    paddingBottom: Spacing['2'],
  },
  backBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  backSpacer: {
    width: 60,
  },
  moreBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  scrollContent: {
    paddingBottom: Spacing['10'],
    width: '100%',
  },
  avatarBlock: {
    alignItems: 'center',
    paddingHorizontal: Spacing['6'],
    paddingTop: Spacing['4'],
    gap: Spacing['2'],
  },
  displayName: {
    fontSize: FontSize['2xl'],
    fontWeight: FontWeight.semiBold,
    letterSpacing: -0.02 * FontSize['2xl'],
    marginTop: Spacing['2'],
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  bio: {
    fontSize: FontSize.sm,
    textAlign: 'center',
    lineHeight: 20,
    marginTop: Spacing['1'],
    paddingHorizontal: Spacing['4'],
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: Spacing['6'],
    marginHorizontal: Spacing['6'],
    paddingVertical: Spacing['4'],
  },
  statItem: {
    flex: 1,
    alignItems: 'center',
    gap: Spacing['1'],
  },
  statNumber: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.bold,
  },
  statDivider: {
    width: 1,
    height: 32,
  },
  actionRow: {
    alignItems: 'center',
    marginTop: Spacing['4'],
  },
  tabRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: Spacing['2'],
    marginTop: Spacing['6'],
    marginBottom: Spacing['4'],
    paddingHorizontal: Spacing['6'],
  },
  tabPill: {
    paddingHorizontal: Spacing['4'],
    paddingVertical: Spacing['2'],
    borderRadius: BorderRadius.full,
    borderWidth: 1,
  },
  tabPillText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
});
