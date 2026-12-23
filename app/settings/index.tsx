import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ScrollView,
  Alert,
  AppState,
  Linking,
  Platform,
} from 'react-native';
import { router, useFocusEffect, type Href } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { crashReportingOn, sendTestCrash } from '@/services/crashReporting';
import * as WebBrowser from 'expo-web-browser';
import { X, UserCircle, LockSimple, Sparkle, Ticket, BellSimple, CalendarBlank, Gift } from 'phosphor-react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from '@/hooks/useTheme';
import { CancelReasonSheet } from '@/components/settings/CancelReasonSheet';
import { recordCancellationFeedback } from '@/services/cancellation';
import { useThemeStore, ThemeMode } from '@/stores/useThemeStore';
import { useAuthStore } from '@/stores/useAuthStore';
import { Button } from '@/components/ui/Button';
import { SettingsRow } from '@/components/settings/SettingsRow';
import * as Application from 'expo-application';
import { appVersionLabel } from '@/utils/appVersion';
import { pushPermission, requestPushNow } from '@/services/push';
import { notificationSettingAction, type PushPermission } from '@/utils/pushIntro';
import { auth } from '@/services/firebase';
import { signOutGoogle } from '@/services/oauth';
import { logOutRevenueCat, presentOfferCodeSheet } from '@/services/revenuecat';
import { presentCustomerCenter } from '@/services/revenuecatUI';
import Constants from 'expo-constants';
import { PRIVACY_POLICY_URL, TERMS_OF_USE_URL } from '@/constants/legal';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';
import { CalendarSheet } from '@/components/calendar/CalendarSheet';
import { useCalendarFeed } from '@/hooks/useCalendarFeed';

const THEME_OPTIONS: { label: string; value: ThemeMode }[] = [
  { label: 'Dark', value: 'dark' },
  { label: 'System', value: 'system' },
  { label: 'Light', value: 'light' },
];

export default function SettingsScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { mode, setMode } = useThemeStore();
  const tier = useAuthStore((s) => s.tier);
  const uid = useAuthStore((s) => s.user?.uid ?? null);

  // Notifications: re-read on focus and on return from iOS Settings, where the switch actually lives.
  const [pushState, setPushState] = useState<PushPermission>('undetermined');
  const refreshPush = useCallback(() => { pushPermission().then(setPushState); }, []);
  useFocusEffect(refreshPush);
  useEffect(() => {
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') refreshPush(); });
    return () => sub.remove();
  }, [refreshPush]);
  const pushRow = notificationSettingAction(pushState);
  const handleNotificationsPress = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (pushRow.action === 'ask' && uid) setPushState(await requestPushNow(uid));
    else if (pushRow.action === 'open_settings') Linking.openSettings();
  }, [pushRow.action, uid]);

  const capitalizedTier = tier ? tier.charAt(0).toUpperCase() + tier.slice(1) : 'Free';

  const handleClose = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.back();
  }, []);

  const handleThemeSelect = useCallback((value: ThemeMode) => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setMode(value);
  }, [setMode]);

  const handleSignOut = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert('Sign out?', "You'll need to sign in again to get back to your trips.", [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: () => {
          // Release the native Google session too — otherwise the SDK
          // silently re-authorizes the same account on the next sign-in.
          // Same reasoning for RevenueCat: without logOut the next user on
          // this device inherits these entitlements until its cache expires.
          Promise.allSettled([signOutGoogle(), logOutRevenueCat()]).finally(() =>
            auth.signOut(),
          );
        },
      },
    ]);
  }, []);

  // Free users get the storefront; subscribers get RevenueCat's Customer
  // Center, which owns cancel / change-plan / refund — flows that need
  // StoreKit APIs we don't otherwise expose, and that Apple expects to exist
  // in-app for auto-renewing subscriptions.
  const handleOpenPrivacyPolicy = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    WebBrowser.openBrowserAsync(PRIVACY_POLICY_URL);
  }, []);

  const handleOpenTerms = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    WebBrowser.openBrowserAsync(TERMS_OF_USE_URL);
  }, []);

  const [cancelVisible, setCancelVisible] = useState(false);
  const [calendarVisible, setCalendarVisible] = useState(false);
  const { token: calendarToken } = useCalendarFeed();
  // Referral program (2026-12-22): Invite friends — give a month, get a month.
  const openInvite = useCallback(() => router.push('/invite' as Href), []);
  const openCalendar = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCalendarVisible(true);
  }, []);
  const closeCalendar = useCallback(() => setCalendarVisible(false), []);
  // Hidden check that crash reports reach Sentry (spec 2026-12-17): long-press the version, then confirm.
  const handleVersionLongPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    if (!crashReportingOn()) {
      Alert.alert('Crash reports are off in this build', 'Only TestFlight, preview and App Store builds send them.');
      return;
    }
    Alert.alert('Send a test crash report?', 'This checks that crash reports reach us. The app will close for the native test.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send a test error', onPress: () => sendTestCrash('js') },
      { text: 'Close the app (native)', style: 'destructive', onPress: () => sendTestCrash('native') },
    ]);
  }, []);

  // Cancelling lands in the same Customer Center as "Subscription" — this row
  // exists so the way out is findable rather than behind a word that reads
  // like billing details. Apple expects cancellation to be reachable in-app
  // without obstruction, and "obvious" is part of that.
  const handleCancelPress = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setCancelVisible(true);
  }, []);

  const handleCancelContinue = useCallback(
    async (reason: string | null, note: string) => {
      setCancelVisible(false);
      // Fire-and-forget. A failed write must never stand between someone and
      // cancelling; the feedback is ours to lose, not theirs.
      recordCancellationFeedback({ tier, reason, note });
      const presented = await presentCustomerCenter();
      if (!presented) {
        Alert.alert(
          'Not available here',
          'Subscription management needs a full build of the app. Manage your plan in your store account settings.',
        );
      }
    },
    [tier],
  );

  const handleRedeemCode = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    presentOfferCodeSheet();
  }, []);

  const handleSubscriptionPress = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    if (tier === 'free') {
      router.push('/paywall');
      return;
    }
    const presented = await presentCustomerCenter();
    if (!presented) {
      // No native module (Expo Go, or a build without purchases-ui). Say so
      // rather than leaving a dead row.
      Alert.alert(
        'Not available here',
        'Subscription management needs a full build of the app. Manage your plan in your store account settings.',
      );
    }
  }, [tier]);

  const sectionStyle = [styles.section, { borderColor: colors.background.cardBorder }];

  return (
    <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
      {/* Header */}
      <View style={[styles.header, { paddingTop: insets.top + Spacing['4'] }]}>
        <Text style={[styles.headerTitle, { color: colors.text.primary }]}>Settings</Text>
        <TouchableOpacity onPress={handleClose} style={styles.closeButton} hitSlop={8} accessibilityLabel="Close">
          <X size={20} color={colors.text.secondary} weight="bold" />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + Spacing['8'] }]}
        showsVerticalScrollIndicator={false}
      >
        {/* Appearance */}
        <Text style={[styles.sectionHeader, { color: colors.text.tertiary }]}>APPEARANCE</Text>
        <View style={sectionStyle}>
          <SettingsRow
            label="Theme"
            accessory={
              <View style={[styles.segmentedControl, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }]}>
                {THEME_OPTIONS.map((option) => {
                  const isActive = mode === option.value;
                  return (
                    <TouchableOpacity
                      key={option.value}
                      onPress={() => handleThemeSelect(option.value)}
                      style={[styles.segmentOption, isActive && { backgroundColor: colors.brand.purple }]}
                      accessibilityLabel={`${option.label} theme`}
                    >
                      <Text style={[styles.segmentText, { color: isActive ? colors.text.inverse : colors.text.tertiary }]}>
                        {option.label}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            }
          />
        </View>

        {/* Account */}
        <Text style={[styles.sectionHeader, { color: colors.text.tertiary }]}>ACCOUNT</Text>
        <View style={sectionStyle}>
          <SettingsRow
            label="Account"
            icon={UserCircle}
            onPress={() => router.push('/settings/account')}
            showDivider
          />
          <SettingsRow
            label="Privacy"
            icon={LockSimple}
            onPress={() => router.push('/settings/privacy')}
            showDivider
          />
          <SettingsRow
            label="Invite friends"
            icon={Gift}
            onPress={openInvite}
            showDivider
          />
          <SettingsRow
            label="Calendar"
            icon={CalendarBlank}
            value={calendarToken ? 'On' : 'Off'}
            onPress={openCalendar}
            showDivider
          />
          <SettingsRow
            label="Notifications"
            icon={BellSimple}
            value={pushRow.label}
            onPress={pushRow.action === 'none' ? undefined : handleNotificationsPress}
            showDivider
          />
          <SettingsRow
            label="Subscription"
            icon={Sparkle}
            value={capitalizedTier}
            onPress={handleSubscriptionPress}
            showDivider={tier !== 'free' || Platform.OS === 'ios'}
          />
          {/* Apple offer codes (e.g. a friend's code) — the only allowed way to redeem one. */}
          {Platform.OS === 'ios' && tier === 'free' ? (
            <SettingsRow label="Redeem a code" icon={Ticket} onPress={handleRedeemCode} />
          ) : null}
          {tier !== 'free' ? (
            <SettingsRow label="Cancel Supernova Pro" onPress={handleCancelPress} />
          ) : null}
        </View>

        {/* About */}
        <Text style={[styles.sectionHeader, { color: colors.text.tertiary }]}>ABOUT</Text>
        <View style={sectionStyle}>
          <SettingsRow label="Privacy policy" onPress={handleOpenPrivacyPolicy} showDivider />
          <SettingsRow label="Terms of use" onPress={handleOpenTerms} showDivider />
          {/* Weather credit (CC BY 4.0): forecasts on trip days come from MET Norway (utils/weather.ts). */}
          <SettingsRow label="Weather data" value="MET Norway" onPress={() => { WebBrowser.openBrowserAsync('https://www.met.no/en').catch(() => {}); }} showDivider />
          {/* Holiday data (spec 2026-11-12): public holidays on trip days come from Nager.Date (services/holidays.ts). */}
          <SettingsRow label="Holiday data" value="Nager.Date" onPress={() => { WebBrowser.openBrowserAsync('https://date.nager.at').catch(() => {}); }} showDivider />
          {/* Version and build ("1.0.4 (33)"): which TestFlight build someone has, at a glance. */}
          <SettingsRow label="Version" onLongPress={handleVersionLongPress} value={appVersionLabel(Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? null, Application.nativeBuildVersion ?? null)} />
        </View>

        {/* Sign out */}
        <View style={styles.signOutSection}>
          <Button
            label="Sign out"
            variant="danger"
            size="lg"
            fullWidth
            onPress={handleSignOut}
            haptic="none"
          />
        </View>
      </ScrollView>

      {/* Asked on the way out, never in the way of it. */}
      <CancelReasonSheet
        visible={cancelVisible}
        onClose={() => setCancelVisible(false)}
        onContinue={handleCancelContinue}
      />
      <CalendarSheet visible={calendarVisible} onClose={closeCalendar} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing['5'],
    paddingBottom: Spacing['4'],
    position: 'relative',
  },
  headerTitle: {
    fontSize: FontSize.lg,
    fontWeight: FontWeight.semiBold,
  },
  closeButton: {
    position: 'absolute',
    right: Spacing['5'],
    bottom: Spacing['4'],
    padding: Spacing['2'],
  },
  scrollContent: {
    paddingHorizontal: Spacing['5'],
  },
  sectionHeader: {
    fontSize: FontSize.xs,
    fontWeight: FontWeight.semiBold,
    letterSpacing: 1,
    marginTop: Spacing['6'],
    marginBottom: Spacing['2'],
  },
  section: {
    borderRadius: BorderRadius.lg,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
  },
  segmentedControl: {
    flexDirection: 'row',
    borderRadius: BorderRadius.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    padding: 2,
  },
  segmentOption: {
    paddingVertical: Spacing['1'],
    paddingHorizontal: Spacing['3'],
    borderRadius: BorderRadius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  segmentText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
  signOutSection: {
    marginTop: Spacing['8'],
  },
});
