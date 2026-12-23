import React, { useCallback, useEffect, useRef } from 'react';
import { Animated, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { UsersThree } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { useReferral } from '@/hooks/useReferral';
import { WalletHeader } from '@/components/wallet/WalletHeader';
import { Button } from '@/components/ui/Button';
import { CopyButton } from '@/components/ui/CopyButton';
import { EmptyState } from '@/components/ui/EmptyState';
import { inviteScreenState, pitchIsPaid, referralCounterLine } from '@/utils/referral';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';
import { SPRING } from '@/constants/motion';

/**
 * Invite friends — "give a month, get a month" (referral program, spec 2026-12-22). Your link, one Share button, and
 * what your invites have earned: free months for free members, the Supernova Ambassador badge for paying ones.
 */
export default function InviteScreen() {
  const { colors } = useTheme();
  const { data, isLoading, isError, refetch, share } = useReferral();
  // The server's paid flag, not the app's tier: a free month makes the tier 'pro' (final review I5).
  const paying = pitchIsPaid({ serverPaid: data?.paid, ambassador: data?.ambassador === true });
  const state = inviteScreenState({ isLoading, isError, hasData: !!data });
  const retry = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    void refetch();
  }, [refetch]);
  const fade = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.spring(fade, { toValue: 1, ...SPRING }).start();
  }, [fade]);

  const handleBack = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (router.canGoBack()) router.back();
    else router.replace('/(tabs)/profile');
  }, []);

  const card = { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder };

  return (
    <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
      <WalletHeader title="Invite friends" onBack={handleBack} />
      <Animated.View style={[styles.fill, { opacity: fade }]}>
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>INVITE FRIENDS</Text>
          <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">Give a month, get a month</Text>
          <Text style={[styles.body, { color: colors.text.secondary }]}>
            {paying
              ? 'A friend who joins with your link gets a month of Pro. When they plan their first trip, you become a Supernova Ambassador.'
              : 'A friend who joins with your link gets a month of Pro. When they plan their first trip, you get one too.'}
          </Text>

          <View style={[styles.card, card]}>
            <Text style={[styles.cardEyebrow, { color: colors.text.tertiary }]}>YOUR LINK</Text>
            {state === 'error' ? (
              <View style={styles.linkRow}>
                <Text style={[styles.errorText, { color: colors.text.secondary }]}>Couldn&apos;t load your link. Check your connection and try again.</Text>
                <TouchableOpacity onPress={retry} style={styles.retry} accessibilityRole="button" accessibilityLabel="Try again">
                  <Text style={[styles.retryText, { color: colors.text.primary }]}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : state === 'loading' || !data ? (
              <View style={[styles.skeleton, { backgroundColor: colors.background.cardBorder }]} accessibilityLabel="Loading your link" />
            ) : (
              <View style={styles.linkRow}>
                <Text selectable style={[styles.link, { color: colors.text.primary }]} numberOfLines={1} adjustsFontSizeToFit>
                  {data.url.replace('https://', '')}
                </Text>
                <CopyButton value={data.url} label="Copy invite link" />
              </View>
            )}
          </View>

          <Button label="Share invite" onPress={share} disabled={!data} size="lg" fullWidth haptic="none" />

          {data && data.joined > 0 ? (
            <View style={styles.counter}>
              <Text style={[styles.counterText, { color: colors.text.primary }]}>{referralCounterLine(data)}</Text>
              {data.capped && !paying ? (
                <Text style={[styles.note, { color: colors.text.tertiary }]}>
                  You&apos;ve earned the most free months for this year. Friends still count toward your total.
                </Text>
              ) : null}
            </View>
          ) : data ? (
            <EmptyState
              size="sm"
              icon={UsersThree}
              title="No friends yet"
              description="Your first invite is one tap away."
            />
          ) : null}
        </ScrollView>
      </Animated.View>
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { paddingHorizontal: Spacing['5'], paddingTop: Spacing['4'], paddingBottom: 100, gap: Spacing['4'] },
  eyebrow: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
  title: { fontSize: 28, fontWeight: FontWeight.semiBold, letterSpacing: -0.6, marginTop: -Spacing['2'] },
  body: { fontSize: 15, lineHeight: 22, marginTop: -Spacing['2'] },
  card: { borderRadius: BorderRadius.xl, borderWidth: StyleSheet.hairlineWidth, padding: Spacing['4'], gap: Spacing['2'] },
  cardEyebrow: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing['2'] },
  link: { flex: 1, fontSize: FontSize.base, fontWeight: FontWeight.medium },
  skeleton: { height: 20, borderRadius: 6, width: '70%' },
  counter: { gap: Spacing['1'], alignItems: 'center' },
  counterText: { fontSize: FontSize.base, fontWeight: FontWeight.medium, textAlign: 'center' },
  note: { fontSize: FontSize.sm, textAlign: 'center' },
  errorText: { flex: 1, fontSize: FontSize.sm, lineHeight: 20 },
  retry: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
});
