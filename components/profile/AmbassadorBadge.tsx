import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Medal } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { FontWeight } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';

/** "Ambassador" — a paying member whose invited friend made a first trip (referral program, spec 2026-12-22). */
export function AmbassadorBadge() {
  const { colors } = useTheme();
  return (
    <View
      style={[styles.pill, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }]}
      accessible
      accessibilityLabel="Supernova Ambassador"
    >
      <Medal size={14} color={colors.brand.purple} weight="duotone" />
      <Text style={[styles.text, { color: colors.text.secondary }]}>AMBASSADOR</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  pill: {
    flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'center', paddingHorizontal: Spacing['2'],
    paddingVertical: 3, borderRadius: 999, borderWidth: StyleSheet.hairlineWidth,
  },
  text: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
});
