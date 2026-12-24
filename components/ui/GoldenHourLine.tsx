import React, { memo, useMemo } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SunHorizon } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { goldenHourLine } from '@/utils/sunTimes';
import { FontSize } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';

/** When the evening light is good that day in that city (spec 2026-12-23), or nothing. Worked out on the phone. */
export const GoldenHourLine = memo(function GoldenHourLine({ countryCode, lat, lng, date }: { countryCode: string | null; lat: number | null; lng: number | null; date: string | null }) {
  const { colors } = useTheme();
  const line = useMemo(() => (date ? goldenHourLine({ countryCode, lat, lng }, date, Date.now()) : null), [countryCode, lat, lng, date]);
  if (!line) return null;
  return (
    <View style={styles.row} accessibilityRole="text">
      <SunHorizon size={14} color={colors.accent.amber} weight="duotone" />
      <Text style={[styles.text, { color: colors.text.secondary }]} numberOfLines={2}>{line}</Text>
    </View>
  );
});

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing['1'] + 2, marginTop: Spacing['1'] },
  text: { flex: 1, fontSize: FontSize.sm, lineHeight: 18 },
});
