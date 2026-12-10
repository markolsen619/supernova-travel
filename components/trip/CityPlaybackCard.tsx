// components/trip/CityPlaybackCard.tsx
import React, { useEffect, useRef, useState } from 'react';
import { Animated, StyleSheet, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { Airplane, Boat, Bus, Car, Train, type Icon } from 'phosphor-react-native';
import { SPRING } from '@/constants/motion';
import { FontWeight } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';
import type { LegMode, Phase } from '@/utils/cityPlayback';

export const LEG_ICONS: Record<LegMode, Icon> = { plane: Airplane, train: Train, bus: Bus, ferry: Boat, car: Car };

/**
 * City-by-city playback's caption and print, over the always-dark trip map (spec 2026-12-09): the arrive / circle /
 * leg card, and the current photo as a framed print with its place's name. Springs in on each phase.
 */
export function CityPlaybackCard({ phase, card, bottom }: { phase: Phase; card: string; bottom: number }) {
  const pop = useRef(new Animated.Value(0)).current;
  const key = `${phase.kind}:${phase.at}`;
  useEffect(() => {
    pop.setValue(0);
    Animated.spring(pop, { toValue: 1, ...SPRING }).start();
  }, [key, pop]);
  const photo = phase.kind === 'photo' ? phase.photo : null;
  // A print shows only once its photo has drawn; one that fails (offline, deleted) is skipped — the card still shows.
  const [loadedUrl, setLoadedUrl] = useState<string | null>(null);
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const printReady = !!photo && loadedUrl === photo.url;
  const LegIcon = phase.kind === 'leg' ? LEG_ICONS[phase.mode] : null;
  const scale = pop.interpolate({ inputRange: [0, 1], outputRange: [0.94, 1] });
  return (
    <View pointerEvents="none" style={[styles.wrap, { bottom }]}>
      {photo && failedUrl !== photo.url ? (
        <Animated.View style={[styles.print, { opacity: printReady ? pop : 0, transform: [{ scale }] }]}>
          <Image
            source={{ uri: photo.url }}
            style={styles.photo}
            contentFit="cover"
            cachePolicy="disk"
            onLoad={() => setLoadedUrl(photo.url)}
            onError={() => setFailedUrl(photo.url)}
          />
          <Text style={styles.place} numberOfLines={1}>{photo.place}</Text>
        </Animated.View>
      ) : null}
      {card ? (
        <Animated.View style={[styles.card, { opacity: pop }]}>
          {LegIcon ? <LegIcon size={16} color="#F5F3F9" weight="duotone" /> : null}
          <Text style={styles.cardText} numberOfLines={1} accessibilityLiveRegion="polite">{card}</Text>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 20, right: 20, alignItems: 'center', gap: Spacing['3'] },
  print: { backgroundColor: '#F5F3F9', padding: 8, paddingBottom: 10, borderRadius: 6, transform: [{ rotate: '-2deg' }] },
  photo: { width: 220, height: 220, borderRadius: 2 },
  place: { marginTop: 8, color: '#1F1C19', fontSize: 13, fontWeight: FontWeight.medium, maxWidth: 220 },
  card: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: 'rgba(11,10,18,0.78)', paddingHorizontal: 14, paddingVertical: 10, borderRadius: 999 },
  cardText: { color: '#F5F3F9', fontSize: 12, fontWeight: FontWeight.medium, letterSpacing: 0.9 },
});
