import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, TouchableOpacity } from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Clipboard from 'expo-clipboard';
import { Check, CopySimple } from 'phosphor-react-native';
import { useTheme } from '@/hooks/useTheme';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';

/** "Copy" that turns into "Copied" for two seconds (email import address, invite link). */
export function CopyButton({ value, label }: { value: string; label: string }) {
  const { colors } = useTheme();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);
  const copy = useCallback(async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    await Clipboard.setStringAsync(value);
    setCopied(true);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }, [value]);
  return (
    <TouchableOpacity onPress={copy} style={styles.copyBtn} accessibilityRole="button" accessibilityLabel={copied ? 'Copied' : label}>
      {copied ? <Check size={16} color={colors.text.primary} weight="bold" /> : <CopySimple size={16} color={colors.text.primary} weight="bold" />}
      <Text style={[styles.copyText, { color: colors.text.primary }]}>{copied ? 'Copied' : 'Copy'}</Text>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  copyBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, minWidth: 64, justifyContent: 'center', paddingHorizontal: Spacing['2'] },
  copyText: { fontSize: FontSize.sm, fontWeight: FontWeight.semiBold },
});
