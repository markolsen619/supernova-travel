import React from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import { BlurView } from 'expo-blur';
import type { ThemeColors } from '@/constants/colors';

/**
 * The background of a floating bottom sheet, matched to the palette its text uses: frosted dark on the dark theme
 * and over the maps, a solid card in light mode. Sheets used to draw the dark blur always, so in light mode their
 * near-black text sat on a near-black sheet. Pass the same `colors` the sheet's content uses.
 */
export function SheetSurface({ colors, children }: { colors: ThemeColors; children: React.ReactNode }) {
  if (colors.blurTint !== 'dark') {
    return <View style={[styles.fill, { backgroundColor: colors.background.elevated }]}>{children}</View>;
  }
  if (Platform.OS === 'ios') return <BlurView intensity={90} tint="dark" style={styles.fill}>{children}</BlurView>;
  return <View style={[styles.fill, styles.androidDark]}>{children}</View>;
}

/** The little grab bar at the top of a sheet, visible on both backgrounds. */
export function SheetHandle({ colors }: { colors: ThemeColors }) {
  return <View style={[styles.handle, { backgroundColor: colors.blurTint === 'dark' ? 'rgba(255,255,255,0.2)' : colors.text.disabled }]} />;
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  androidDark: { backgroundColor: 'rgba(10,10,26,0.97)' },
  handle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center' },
});
