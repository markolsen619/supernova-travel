import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Gift, X } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useTripList } from '@/hooks/useTripList';
import { useAuthStore } from '@/stores/useAuthStore';
import { shouldShowReferralCard } from '@/utils/referral';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';
import { springTo } from '@/constants/motion';

const shownKey = (uid: string) => `referralCardShown:${uid}`;

/**
 * "Love it? Invite a friend" — once, on the owner's first trip (referral program, spec 2026-12-22). Dismissed for good
 * by its ✕ or by tapping Invite.
 */
export function InviteFriendsCard({ isOwner }: { isOwner: boolean }) {
  const { colors } = useTheme();
  const uid = useAuthStore((s) => s.user?.uid ?? null);
  const { data: ownTrips = [] } = useTripList(isOwner ? uid : null);
  const [dismissed, setDismissed] = useState(true);

  useEffect(() => {
    if (!uid) return;
    AsyncStorage.getItem(shownKey(uid)).then((v) => setDismissed(v !== null)).catch(() => setDismissed(true));
  }, [uid]);

  const dismiss = useCallback(() => {
    setDismissed(true);
    if (uid) AsyncStorage.setItem(shownKey(uid), '1').catch(() => undefined);
  }, [uid]);

  const invite = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    dismiss();
    router.push('/invite' as Href);
  }, [dismiss]);

  const close = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    dismiss();
  }, [dismiss]);

  const ownCount = ownTrips.filter((t) => t.authorUid === uid).length;
  const visible = shouldShowReferralCard({ isOwner, ownTripCount: ownCount, dismissed });

  const entrance = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    if (!visible) return;
    entrance.setValue(0);
    const spring = springTo(entrance, 1);
    spring.start();
    return () => spring.stop();
  }, [visible, entrance]);

  if (!visible) return null;

  return (
    <Animated.View
      style={[
        styles.card,
        { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder },
        { opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [16, 0] }) }] },
      ]}
    >
      <Gift size={22} color={colors.brand.purple} weight="duotone" />
      <View style={styles.text}>
        <Text style={[styles.title, { color: colors.text.primary }]}>Love it? Invite a friend</Text>
        <Text style={[styles.sub, { color: colors.text.secondary }]}>They get a month of Pro.</Text>
      </View>
      <TouchableOpacity onPress={invite} style={[styles.invite, { borderColor: colors.text.primary }]} accessibilityRole="button">
        <Text style={[styles.inviteText, { color: colors.text.primary }]}>Invite</Text>
      </TouchableOpacity>
      <TouchableOpacity onPress={close} hitSlop={10} style={styles.close} accessibilityLabel="Dismiss" accessibilityRole="button">
        <X size={14} color={colors.text.tertiary} weight="bold" />
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], marginHorizontal: 20, marginTop: Spacing['3'],
    padding: Spacing['4'], borderRadius: BorderRadius.xl, borderWidth: StyleSheet.hairlineWidth,
  },
  text: { flex: 1 },
  title: { fontSize: FontSize.base, fontWeight: FontWeight.semiBold },
  sub: { fontSize: FontSize.sm, marginTop: 2 },
  invite: { minHeight: 44, paddingHorizontal: Spacing['4'], borderRadius: 22, borderWidth: 1, justifyContent: 'center' },
  inviteText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
  close: { minWidth: 28, minHeight: 28, alignItems: 'center', justifyContent: 'center' },
});
