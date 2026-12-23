import { useCallback, useMemo, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  useWindowDimensions,
  ListRenderItemInfo,
  NativeSyntheticEvent,
  NativeScrollEvent,
  Animated,
} from 'react-native';
import { router } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { doc, updateDoc } from 'firebase/firestore';
import { auth, db } from '@/services/firebase';
import { useTheme } from '@/hooks/useTheme';
import { useOnboardingShowcase } from '@/hooks/useOnboardingShowcase';
import { onboardingSlides } from '@/utils/onboardingShowcase';
import { OnboardingItinerarySlide } from '@/components/onboarding/OnboardingItinerarySlide';
import { OnboardingFlyoverSlide } from '@/components/onboarding/OnboardingFlyoverSlide';
import { OnboardingWalletSlide } from '@/components/onboarding/OnboardingWalletSlide';
import { OnboardingProSlide } from '@/components/onboarding/OnboardingProSlide';
import { OnboardingFollowSlide } from '@/components/onboarding/OnboardingFollowSlide';
import { useTravelerSuggestions } from '@/hooks/useTravelerSuggestions';
import { useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/Button';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';
import { SPRING } from '@/constants/motion';

// AI itinerary, flyover, wallet, Pro (first five minutes, 2026-12-22 — Discover and Community dropped), then Travelers
// to follow when anyone is eligible (utils/onboardingShowcase onboardingSlides).

function markOnboardingComplete() {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  // Do NOT await this write. services/firebase.ts uses plain getFirestore
  // with no offline persistence configured, so this promise does not resolve
  // from a local queue — it hangs until the server acknowledges. Awaiting it
  // would strand an offline user on this screen after tapping "Get started"
  // with no feedback. Fire-and-forget worst case: they see onboarding once
  // more next launch — annoying, not a hang.
  updateDoc(doc(db, 'users', uid), { hasSeenOnboarding: true })
    .catch((error) => console.warn('[onboarding] failed to persist hasSeenOnboarding:', error));
}

function DotItem({ active }: { active: boolean }) {
  const { colors } = useTheme();
  const width = useRef(new Animated.Value(active ? 24 : 8)).current;

  useEffect(() => {
    Animated.spring(width, { toValue: active ? 24 : 8, ...SPRING, useNativeDriver: false }).start();
  }, [active, width]);

  return (
    <Animated.View
      style={[
        styles.dot,
        { backgroundColor: active ? colors.text.primary : colors.background.cardBorder, width },
      ]}
    />
  );
}

export default function OnboardingScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [activeIndex, setActiveIndex] = useState(0);
  const listRef = useRef<FlatList<number>>(null);
  const scrollX = useRef(new Animated.Value(0)).current;
  const showcase = useOnboardingShowcase();
  const { suggestions } = useTravelerSuggestions();
  const queryClient = useQueryClient();
  // Follows made here must count in the feed straight away (its suggestions page shows while you follow < 3).
  const refreshSuggestions = useCallback(() => { queryClient.invalidateQueries({ queryKey: ['travelerSuggestions'] }); }, [queryClient]);
  const slides = useMemo(() => onboardingSlides(suggestions.length > 0), [suggestions.length]);
  const slideCount = slides.length;
  const slideIndexes = useMemo(() => Array.from({ length: slideCount }, (_, i) => i), [slideCount]);

  const handleFinish = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    markOnboardingComplete();
    refreshSuggestions();
    router.replace('/(tabs)');
  }, [refreshSuggestions]);

  const handleSeePlans = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    markOnboardingComplete();
    refreshSuggestions();
    router.replace('/paywall');
  }, [refreshSuggestions]);

  const handleNext = useCallback(() => {
    if (activeIndex < slideCount - 1) {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      const next = activeIndex + 1;
      listRef.current?.scrollToIndex({ index: next, animated: true });
      setActiveIndex(next);
    } else {
      handleFinish();
    }
  }, [activeIndex, handleFinish, slideCount]);

  const handleSkip = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    markOnboardingComplete();
    router.replace('/(tabs)');
  }, []);

  const onMomentumScrollEnd = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      const newIndex = Math.round(e.nativeEvent.contentOffset.x / width);
      setActiveIndex(newIndex);
    },
    [width]
  );

  // Every slide anchors its photo or avatar grid to the top of the screen with
  // a percentage height, so without this inset the imagery runs under the
  // status bar and Dynamic Island — cropping exactly the part of a face or a
  // skyline the slide exists to show. One wrapper here rather than the same
  // inset repeated in five components, each of which would have to remember.
  const renderSlide = useCallback(
    ({ item: index }: ListRenderItemInfo<number>) => {
      const active = index === activeIndex;
      // Named slideContent, not content — `content` is already the
      // useOnboardingShowcase() result in this scope.
      const slideContent = ((): React.ReactElement => {
      switch (slides[index]) {
        case 'itinerary':
          return <OnboardingItinerarySlide active={active} itinerary={showcase.itinerary} />;
        case 'flyover':
          return <OnboardingFlyoverSlide active={active} />;
        case 'wallet':
          return <OnboardingWalletSlide active={active} />;
        case 'follow':
          return <OnboardingFollowSlide active={active} suggestions={suggestions} />;
        default:
          return <OnboardingProSlide active={active} />;
      }
      })();
      return <View style={{ flex: 1, paddingTop: insets.top }}>{slideContent}</View>;
    },
    [activeIndex, showcase, insets.top, suggestions, slides]
  );

  const isLast = activeIndex === slideCount - 1;

  return (
    <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
      {!isLast && (
        <TouchableOpacity style={styles.skipBtn} onPress={handleSkip} activeOpacity={0.7}>
          <Text style={[styles.skipText, { color: colors.text.secondary }]}>Skip</Text>
        </TouchableOpacity>
      )}

      <Animated.FlatList
        ref={listRef}
        data={slideIndexes}
        keyExtractor={(i) => String(i)}
        renderItem={renderSlide}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { x: scrollX } } }],
          { useNativeDriver: true }
        )}
        onMomentumScrollEnd={onMomentumScrollEnd}
        style={styles.flatList}
        bounces={false}
        getItemLayout={(_, index) => ({ length: width, offset: width * index, index })}
      />

      <View style={styles.controls}>
        <View style={styles.dots}>
          {slideIndexes.map((i) => (
            <DotItem key={i} active={i === activeIndex} />
          ))}
        </View>

        <Button
          label={isLast ? (slides[activeIndex] === 'follow' ? 'Continue' : 'Get started') : 'Next'}
          onPress={handleNext}
          variant="primary"
          size="lg"
          fullWidth
          haptic="none"
        />

        {slides[activeIndex] === 'pro' ? (
          <TouchableOpacity onPress={handleSeePlans} activeOpacity={0.7} style={styles.seePlans}>
            <Text style={[styles.seePlansText, { color: colors.text.secondary }]}>See plans</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  skipBtn: {
    position: 'absolute',
    top: 60,
    right: Spacing['6'],
    zIndex: 10,
    paddingHorizontal: Spacing['3'],
    paddingVertical: Spacing['2'],
  },
  skipText: { fontSize: FontSize.base, fontWeight: FontWeight.medium },
  flatList: { flex: 1 },
  // Same cap as the slide text, so the button lines up with it on iPad.
  controls: { paddingHorizontal: Spacing['6'], paddingBottom: 48, gap: Spacing['5'], width: '100%', maxWidth: 560, alignSelf: 'center' },
  dots: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: Spacing['2'] },
  dot: { height: 8, borderRadius: 4 },
  seePlans: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingVertical: Spacing['2'],
  },
  seePlansText: { fontSize: FontSize.sm, fontWeight: FontWeight.medium, textDecorationLine: 'underline' },
});
