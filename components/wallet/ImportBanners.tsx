import React, { useCallback } from 'react';
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Copy, Prohibit, EnvelopeSimple, X } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { suggestionRows, applySuggestionPatch, dismissSuggestionPatch } from '@/utils/importHistory';
import { BorderRadius, Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';
import type { BoardingPass, Reservation } from '@/types';

/**
 * Smart import's banners on a booking (spec 2026-12-11, trust rules 1, 4, 5): the email's value for a field the
 * person edited ("The email says … · Use it"), a cancellation ("Remove / Keep") and a possible duplicate
 * ("Merge / Keep both"). Nothing changes without a tap.
 */
export function ImportBanners({ booking, onUpdate, onRemove, onOpenOther, onMerge }: {
  kind: 'boarding_pass' | 'reservation'; booking: Reservation | BoardingPass;
  onUpdate: (patch: Record<string, unknown>) => void; onRemove: () => void; onOpenOther: (id: string) => void; onMerge: (otherId: string) => void;
}) {
  const { colors } = useTheme();
  const tap = useCallback((fn: () => void) => () => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); fn(); }, []);
  const rows = suggestionRows(booking);
  const cancelled = booking.cancelledByImport;
  const dup = booking.possibleDuplicateOf;
  if (!rows.length && !cancelled && !dup) return null;
  const card = [styles.card, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }];
  const btn = (labelText: string, onPress: () => void, primary = false) => (
    <TouchableOpacity onPress={tap(onPress)} style={[styles.btn, primary && { backgroundColor: colors.text.primary }]} accessibilityRole="button">
      <Text style={[styles.btnText, { color: primary ? colors.background.primary : colors.text.primary }]}>{labelText}</Text>
    </TouchableOpacity>
  );
  return (
    <View style={styles.wrap}>
      {cancelled ? (
        <View style={card}>
          <View style={styles.head}><Prohibit size={18} color={colors.text.secondary} weight="duotone" />
            <Text style={[styles.title, { color: colors.text.primary }]}>
              Cancelled, per your email on {new Date(cancelled.sentAtMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}
            </Text></View>
          <View style={styles.actions}>{btn('Remove', onRemove, true)}{btn('Keep', () => onUpdate({ cancelledByImport: null }))}</View>
        </View>
      ) : null}
      {dup ? (
        <View style={card}>
          <View style={styles.head}><Copy size={18} color={colors.text.secondary} weight="duotone" />
            <Text style={[styles.title, { color: colors.text.primary }]}>This looks like a booking you already have</Text></View>
          <View style={styles.actions}>
            {btn('Merge', () => onMerge(dup), true)}
            {btn('Keep both', () => onUpdate({ possibleDuplicateOf: null }))}
            {btn('See the other', () => onOpenOther(dup))}
          </View>
        </View>
      ) : null}
      {rows.map((r) => (
        <View key={r.field} style={card}>
          <View style={styles.head}>
            <EnvelopeSimple size={18} color={colors.text.secondary} weight="duotone" />
            <Text style={[styles.title, { color: colors.text.primary }]}>The email says {r.label} {r.value}</Text>
            <TouchableOpacity onPress={tap(() => onUpdate(dismissSuggestionPatch(booking, r.field)))} style={styles.close} accessibilityLabel={`Dismiss the email's ${r.label}`}>
              <X size={14} color={colors.text.tertiary} weight="bold" />
            </TouchableOpacity>
          </View>
          <View style={styles.actions}>{btn('Use it', () => onUpdate(applySuggestionPatch(booking, r.field)), true)}</View>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: Spacing['3'] },
  card: { borderRadius: BorderRadius.xl, borderWidth: StyleSheet.hairlineWidth, padding: Spacing['4'], gap: Spacing['3'] },
  head: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'] },
  title: { flex: 1, fontSize: FontSize.base, fontWeight: FontWeight.medium },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginVertical: -12, marginRight: -12 },
  actions: { flexDirection: 'row', gap: Spacing['2'], flexWrap: 'wrap' },
  btn: { minHeight: 44, paddingHorizontal: Spacing['4'], borderRadius: BorderRadius.full, justifyContent: 'center' },
  btnText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
});
