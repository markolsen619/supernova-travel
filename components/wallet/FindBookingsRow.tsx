import React, { useCallback } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CalendarCheck, CaretRight } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';

/** The wallet's way into Find my bookings: one slim line under Email import's, same shape. Free users see the count, then the paywall. */
export function FindBookingsRow() {
  const { colors } = useTheme();
  const open = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push('/(wallet)/find-bookings');
  }, []);
  return (
    <TouchableOpacity
      onPress={open}
      style={[styles.row, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }]}
      accessibilityRole="button"
      accessibilityLabel="Find my bookings in your calendar"
    >
      <CalendarCheck size={18} color={colors.text.secondary} weight="duotone" />
      <Text style={[styles.title, { color: colors.text.primary }]} numberOfLines={1}>Find my bookings in your calendar</Text>
      <CaretRight size={16} color={colors.text.tertiary} weight="bold" />
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: Spacing['2'], minHeight: 44, marginHorizontal: Spacing['5'],
    marginBottom: Spacing['3'], paddingHorizontal: Spacing['3'], borderRadius: BorderRadius.lg, borderWidth: StyleSheet.hairlineWidth,
  },
  title: { flex: 1, fontSize: FontSize.sm, fontWeight: FontWeight.medium },
});
