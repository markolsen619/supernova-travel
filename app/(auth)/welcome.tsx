import { useEffect, useRef } from 'react';
import { View, Text, Image, StyleSheet, Animated } from 'react-native';
import { Link } from 'expo-router';
import { Button } from '@/components/ui/Button';
import { LegalLinks } from '@/components/legal/LegalLinks';
import { StarField } from '@/components/animations/StarField';
import { useLayout } from '@/hooks/useLayout';
import { DarkColors } from '@/constants/colors';
import { FontSize } from '@/constants/typography';
import { Spacing } from '@/constants/spacing';
import { SPRING } from '@/constants/motion';

export default function WelcomeScreen() {
  const { width } = useLayout();
  const logoOpacity     = useRef(new Animated.Value(0)).current;
  const logoTranslateY  = useRef(new Animated.Value(10)).current;
  const taglineOpacity  = useRef(new Animated.Value(0)).current;
  const actionsOpacity  = useRef(new Animated.Value(0)).current;
  const actionsTranslateY = useRef(new Animated.Value(16)).current;

  useEffect(() => {
    Animated.sequence([
      Animated.delay(400),
      Animated.parallel([
        Animated.timing(logoOpacity,    { toValue: 1, duration: 500, useNativeDriver: true }),
        Animated.spring(logoTranslateY, { toValue: 0, ...SPRING }),
      ]),
    ]).start();

    Animated.sequence([
      Animated.delay(650),
      Animated.timing(taglineOpacity, { toValue: 1, duration: 400, useNativeDriver: true }),
    ]).start();

    Animated.sequence([
      Animated.delay(850),
      Animated.parallel([
        Animated.timing(actionsOpacity,     { toValue: 1, duration: 400, useNativeDriver: true }),
        Animated.timing(actionsTranslateY,  { toValue: 0, duration: 400, useNativeDriver: true }),
      ]),
    ]).start();
  }, []);

  return (
    <View style={styles.container}>
      {/* Same starfield as the splash — the handoff reads as one continuous sky */}
      <StarField starCount={70} />

      {/* Hero — logo + tagline */}
      <View style={styles.hero}>
        <Animated.View style={{ opacity: logoOpacity, transform: [{ translateY: logoTranslateY }] }}>
          <Image
            source={require('@/assets/images/SupernovaLogo.png')}
            style={[styles.logo, { width: width * 0.975 }]}
            resizeMode="contain"
          />
        </Animated.View>
        <Animated.Text style={[styles.tagline, { opacity: taglineOpacity }]}>
          Plan trips your way or with AI. Keep all your bookings in one place.
        </Animated.Text>
      </View>

      {/* CTA buttons — colors={DarkColors} pins these to the splash's palette;
          without it, Button's own useTheme() would follow the user's
          light/dark app setting instead of staying dark on this immersive
          screen (the same bug class fixed for search.tsx's result rows). */}
      <Animated.View style={[styles.actions, { opacity: actionsOpacity, transform: [{ translateY: actionsTranslateY }] }]}>
        <Link href="/(auth)/sign-up" asChild>
          <Button label="Get started" variant="primary" size="lg" fullWidth haptic="light" colors={DarkColors} />
        </Link>
        <View style={styles.spacer} />
        <Link href="/(auth)/sign-in" asChild>
          <Button label="Sign in" variant="ghost" size="lg" fullWidth haptic="light" colors={DarkColors} />
        </Link>
      </Animated.View>

      <View style={styles.legal}>
        <Text style={styles.terms}>By continuing, you agree to the terms of use and privacy policy.</Text>
        <LegalLinks color={DarkColors.text.tertiary} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: DarkColors.background.primary,
  },
  hero: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: Spacing['8'],
  },
  logo: {
    height: 180,
    marginBottom: Spacing['4'],
  },
  // Two short sentences that say what the app is (first five minutes, 2026-12-22): a reading measure, not a tracked-out slogan.
  tagline: {
    fontSize: FontSize.lg,
    lineHeight: 26,
    color: DarkColors.text.secondary,
    textAlign: 'center',
    paddingHorizontal: Spacing['8'],
    maxWidth: 420,
  },
  actions: {
    paddingHorizontal: Spacing['6'],
    paddingBottom: Spacing['6'],
    // Buttons stop stretching on iPad. No iPhone is wide enough to reach it.
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  spacer: { height: Spacing['3'] },
  legal: {
    paddingHorizontal: Spacing['6'],
    paddingBottom: Spacing['6'],
    maxWidth: 480,
    alignSelf: 'center',
  },
  terms: {
    fontSize: FontSize.xs,
    color: DarkColors.text.tertiary,
    textAlign: 'center',
    lineHeight: 16,
  },
});
