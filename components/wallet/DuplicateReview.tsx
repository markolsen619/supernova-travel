import React, { useState } from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import * as Haptics from 'expo-haptics';
import { Copy, X } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import type { DupPair } from '@/utils/bookingDuplicates';
import { BorderRadius, Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';

/** "2 bookings look like duplicates · Review" (spec): each pair Merge or Keep both. Nothing merges without a tap. */
export function DuplicateReview({ pairs, titleFor, onMerge, onKeepBoth }: {
  pairs: DupPair[]; titleFor: (kind: DupPair['kind'], id: string) => string; onMerge: (pair: DupPair) => void; onKeepBoth: (pair: DupPair) => void;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  if (!pairs.length) return null;
  return (
    <>
      <TouchableOpacity
        onPress={() => { Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light); setOpen(true); }}
        style={[styles.banner, { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder }]}
        accessibilityRole="button"
      >
        <Copy size={18} color={colors.text.secondary} weight="duotone" />
        <Text style={[styles.bannerText, { color: colors.text.primary }]}>
          {pairs.length === 1 ? '2 bookings look like duplicates' : `${pairs.length} pairs of bookings look like duplicates`}
        </Text>
        <Text style={[styles.review, { color: colors.brand.purple }]}>Review</Text>
      </TouchableOpacity>
      <Modal visible={open} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => setOpen(false)}>
        <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">Possible duplicates</Text>
            <TouchableOpacity onPress={() => setOpen(false)} style={styles.close} accessibilityLabel="Close"><X size={20} color={colors.text.secondary} weight="bold" /></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.content}>
            {pairs.map((p) => (
              <View key={p.key} style={[styles.card, { backgroundColor: colors.background.card }]}>
                <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>{p.sure ? 'SAME CONFIRMATION' : 'LOOKS ALIKE'}</Text>
                <Text style={[styles.name, { color: colors.text.primary }]}>{titleFor(p.kind, p.a)}</Text>
                <Text style={[styles.name, { color: colors.text.primary }]}>{titleFor(p.kind, p.b)}</Text>
                <View style={styles.actions}>
                  <TouchableOpacity onPress={() => onMerge(p)} style={[styles.btn, { backgroundColor: colors.text.primary }]} accessibilityRole="button">
                    <Text style={[styles.btnText, { color: colors.background.primary }]}>Merge</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => onKeepBoth(p)} style={styles.btn} accessibilityRole="button">
                    <Text style={[styles.btnText, { color: colors.text.primary }]}>Keep both</Text>
                  </TouchableOpacity>
                </View>
              </View>
            ))}
          </ScrollView>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  banner: { flexDirection: 'row', alignItems: 'center', gap: Spacing['3'], minHeight: 48, paddingHorizontal: Spacing['4'], borderRadius: BorderRadius.xl, borderWidth: StyleSheet.hairlineWidth, marginHorizontal: 20, marginBottom: Spacing['4'] },
  bannerText: { flex: 1, fontSize: FontSize.sm, fontWeight: FontWeight.medium },
  review: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20 },
  title: { flex: 1, fontSize: 22, fontWeight: '600', letterSpacing: -0.4 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, gap: Spacing['4'] },
  card: { borderRadius: BorderRadius.xl, padding: Spacing['4'], gap: 6 },
  eyebrow: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
  name: { fontSize: FontSize.base },
  actions: { flexDirection: 'row', gap: Spacing['2'], marginTop: Spacing['2'] },
  btn: { minHeight: 44, paddingHorizontal: Spacing['4'], borderRadius: BorderRadius.full, justifyContent: 'center' },
  btnText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
});
