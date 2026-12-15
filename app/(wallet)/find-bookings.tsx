import React from 'react';
import { ScrollView, StyleSheet, Switch, Text, View } from 'react-native';
import { router } from 'expo-router';
import { CalendarCheck, ShieldCheck } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { WalletHeader } from '@/components/wallet/WalletHeader';
import { Button } from '@/components/ui/Button';
import { useFindBookings } from '@/hooks/useFindBookings';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';

/**
 * Find my bookings (spec 2026-12-11): Gmail and Apple Mail already put flights, trains and hotels in your calendar —
 * one tap turns them into wallet bookings, through smart import (no duplicates; the calendar only fills blanks).
 */
export default function FindBookingsScreen() {
  const { colors } = useTheme();
  const { state, summary, error, freeCount, start, consentSheet, auto, setAuto } = useFindBookings();
  const busy = state === 'asking' || state === 'running';
  return (
    <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
      <WalletHeader title="Find my bookings" onBack={() => router.back()} />
      <ScrollView contentContainerStyle={styles.content}>
        <View style={[styles.icon, { backgroundColor: colors.background.card }]}>
          <CalendarCheck size={30} color={colors.brand.purple} weight="duotone" />
        </View>
        <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">Your bookings are probably already in your calendar</Text>
        <Text style={[styles.body, { color: colors.text.secondary }]}>
          Gmail and Apple Mail add flights, trains, hotels and reservations to your calendar. Supernova reads just those — upcoming travel, nothing else — and adds them to your wallet.
        </Text>
        <View style={[styles.note, { backgroundColor: colors.background.card }]}>
          <ShieldCheck size={18} color={colors.text.secondary} weight="duotone" />
          <Text style={[styles.noteText, { color: colors.text.secondary }]}>Nothing is ever added twice, and your calendar is never changed.</Text>
        </View>
        <Button label={state === 'running' ? 'Reading your calendar…' : 'Find my bookings'} onPress={start} loading={busy} disabled={busy} size="lg" />
        {freeCount != null ? (
          <Text style={[styles.result, { color: colors.text.primary }]}>
            {freeCount ? `Found ${freeCount} travel booking${freeCount === 1 ? '' : 's'} in your calendar · Unlock with Pro` : 'No travel bookings in your calendar yet'}
          </Text>
        ) : null}
        {summary ? <Text style={[styles.result, { color: colors.text.primary }]} accessibilityLiveRegion="polite">{summary}</Text> : null}
        {error ? <Text style={[styles.error, { color: colors.text.secondary }]}>{error}</Text> : null}
        {state === 'done' || auto ? (
          <View style={[styles.switchRow, { borderColor: colors.background.cardBorder }]}>
            <View style={styles.switchText}>
              <Text style={[styles.switchTitle, { color: colors.text.primary }]}>Check my calendar for new bookings</Text>
              <Text style={[styles.switchSub, { color: colors.text.tertiary }]}>Once a day when you open Supernova</Text>
            </View>
            <Switch value={auto} onValueChange={setAuto} accessibilityLabel="Check my calendar for new bookings" />
          </View>
        ) : null}
      </ScrollView>
      {consentSheet}
    </View>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  content: { padding: 20, gap: Spacing['4'] },
  icon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 24, fontWeight: FontWeight.semiBold, letterSpacing: -0.4 },
  body: { fontSize: FontSize.base, lineHeight: 22 },
  note: { flexDirection: 'row', gap: Spacing['3'], alignItems: 'center', padding: Spacing['4'], borderRadius: BorderRadius.xl },
  noteText: { flex: 1, fontSize: FontSize.sm },
  result: { fontSize: FontSize.base, fontWeight: FontWeight.medium, textAlign: 'center' },
  error: { fontSize: FontSize.sm, textAlign: 'center' },
  switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], borderTopWidth: StyleSheet.hairlineWidth, paddingTop: Spacing['4'], minHeight: 56 },
  switchText: { flex: 1 },
  switchTitle: { fontSize: FontSize.base },
  switchSub: { fontSize: FontSize.xs },
});
