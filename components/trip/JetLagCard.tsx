import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AirplaneLanding, Moon, Sun } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { JET_LAG_FOOTER, type JetLagPlan } from '@/utils/jetLag';

const icon = (label: string) => (label === 'Before you leave' ? Moon : label === 'The day you arrive' ? AirplaneLanding : Sun);

/** What to do about the time difference (spec 2026-12-23), at the top of Before you go. */
export function JetLagCard({ plan }: { plan: JetLagPlan }) {
  const { colors } = useTheme();
  return (
    <View style={styles.section}>
      <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>JET LAG</Text>
      <View style={[styles.card, { backgroundColor: colors.background.card }]}>
        <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">{plan.title}</Text>
        {plan.rows.map((r) => {
          const RowIcon = icon(r.label);
          return (
            <View key={r.label} style={styles.row} accessible accessibilityLabel={`${r.label}. ${r.text}`}>
              <RowIcon size={16} color={colors.text.secondary} weight="duotone" />
              <View style={styles.rowText}>
                <Text style={[styles.label, { color: colors.text.tertiary }]}>{r.label}</Text>
                <Text style={[styles.value, { color: colors.text.primary }]}>{r.text}</Text>
              </View>
            </View>
          );
        })}
      </View>
      <Text style={[styles.footer, { color: colors.text.secondary }]}>{JET_LAG_FOOTER}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { gap: 8 },
  eyebrow: { fontSize: 11, fontWeight: '500', letterSpacing: 0.9 },
  card: { borderRadius: 16, paddingHorizontal: 16, paddingVertical: 4 },
  title: { fontSize: 17, fontWeight: '500', letterSpacing: -0.2, paddingTop: 12, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingVertical: 8 },
  rowText: { flex: 1 },
  label: { fontSize: 13 },
  value: { fontSize: 15, lineHeight: 21 },
  footer: { fontSize: 12, lineHeight: 17 },
});
