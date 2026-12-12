import React from 'react';
import { Modal, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { X } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { changeLine, type ImportEntry } from '@/utils/importHistory';
import { Spacing } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';

/** What emails changed on a booking, newest first, each change undoable (spec trust rule 3). */
export function ImportHistorySheet({ visible, history, onUndo, onClose }: { visible: boolean; history: ImportEntry[]; onUndo: (index: number) => void; onClose: () => void }) {
  const { colors } = useTheme();
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <View style={[styles.fill, { backgroundColor: colors.background.primary }]}>
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text.primary }]} accessibilityRole="header">What changed</Text>
          <TouchableOpacity onPress={onClose} style={styles.close} accessibilityLabel="Close"><X size={20} color={colors.text.secondary} weight="bold" /></TouchableOpacity>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          {history.map((e, i) => (
            <View key={`${e.atMs}-${i}`} style={[styles.row, { borderColor: colors.background.cardBorder }]}>
              <Text style={[styles.eyebrow, { color: colors.text.tertiary }]}>
                {`FROM YOUR ${e.source === 'calendar' ? 'CALENDAR' : 'EMAIL'} · ${new Date(e.sentAtMs).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }).toUpperCase()}`}
              </Text>
              {e.changes.map((c) => (
                <Text key={c.field} style={[styles.change, { color: e.undone ? colors.text.tertiary : colors.text.primary }, e.undone && styles.struck]}>{changeLine(c)}</Text>
              ))}
              {e.undone ? <Text style={[styles.undone, { color: colors.text.tertiary }]}>Undone</Text> : (
                <TouchableOpacity onPress={() => onUndo(i)} style={styles.undo} accessibilityRole="button" accessibilityLabel="Undo this change">
                  <Text style={[styles.undoText, { color: colors.brand.purple }]}>Undo</Text>
                </TouchableOpacity>
              )}
            </View>
          ))}
        </ScrollView>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 20, paddingTop: 20 },
  title: { flex: 1, fontSize: 22, fontWeight: '600', letterSpacing: -0.4 },
  close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  content: { padding: 20, gap: Spacing['4'] },
  row: { borderBottomWidth: StyleSheet.hairlineWidth, paddingBottom: Spacing['4'], gap: 6 },
  eyebrow: { fontSize: 11, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
  change: { fontSize: FontSize.base },
  struck: { textDecorationLine: 'line-through' },
  undo: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center' },
  undoText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
  undone: { fontSize: FontSize.sm },
});
