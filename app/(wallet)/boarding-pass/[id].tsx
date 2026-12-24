import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
  Animated,
} from 'react-native';
import { useRef, useCallback, useState } from 'react';
import { deleteField } from 'firebase/firestore';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { AirplaneTilt } from 'phosphor-react-native';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadErrorState } from '@/components/ui/LoadErrorState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { BookingTripRow } from '@/components/wallet/BookingTripRow';
import { FromEmail } from '@/components/wallet/FromEmail';
import { TripSuggestionCard } from '@/components/wallet/TripSuggestionCard';
import { useTheme } from '@/hooks/useTheme';
import { WalletHeader } from '@/components/wallet/WalletHeader';
import { useBoardingPasses } from '@/hooks/useBoardingPasses';
import { BoardingPassCard } from '@/components/wallet/BoardingPassCard';
import { BarcodeDisplay } from '@/components/wallet/BarcodeDisplay';
import { FlightStatusUpsell } from '@/components/wallet/FlightStatusUpsell';
import { Spacing, BorderRadius } from '@/constants/spacing';
import { FontSize, FontWeight } from '@/constants/typography';
import { SPRING } from '@/constants/motion';
import type { BoardingPass } from '@/types';
import { requireOnline } from '@/services/offline';
import { CalendarSwitchRow } from '@/components/wallet/CalendarSwitchRow';
import { AddToAppleWallet } from '@/components/wallet/AddToAppleWallet';
import { AddToGoogleWallet } from '@/components/wallet/AddToGoogleWallet';
import { CheckInButton } from '@/components/wallet/CheckInButton';
import { ImportBanners } from '@/components/wallet/ImportBanners';
import { ImportHistorySheet } from '@/components/wallet/ImportHistorySheet';
import { importedLine, undoPatch } from '@/utils/importHistory';
import { mergeBookings } from '@/services/bookingMerge';
import { mergeOrder } from '@/utils/bookingDuplicates';
import { useQueryClient } from '@tanstack/react-query';

const CARD_HEIGHT = 200;

function FlippableCard({ pass }: { pass: BoardingPass }) {
  const { colors } = useTheme();
  const flipValue = useRef(new Animated.Value(0)).current;
  const isFlipped = useRef(false);

  const handleFlip = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    isFlipped.current = !isFlipped.current;
    Animated.spring(flipValue, {
      toValue: isFlipped.current ? 1 : 0,
      ...SPRING,
    }).start();
  };

  const frontRotateY = flipValue.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });
  const backRotateY  = flipValue.interpolate({ inputRange: [0, 1], outputRange: ['180deg', '360deg'] });

  const frontAnimStyle = {
    transform: [{ perspective: 1000 }, { rotateY: frontRotateY }],
    backfaceVisibility: 'hidden' as const,
  };
  const backAnimStyle = {
    transform: [{ perspective: 1000 }, { rotateY: backRotateY }],
    backfaceVisibility: 'hidden' as const,
  };

  return (
    <TouchableOpacity
      activeOpacity={1}
      onPress={handleFlip}
      style={[styles.flipContainer, { height: CARD_HEIGHT }]}
    >
      {/* Front — boarding pass card */}
      <Animated.View style={[StyleSheet.absoluteFill, frontAnimStyle]}>
        <BoardingPassCard pass={pass} onPress={() => {}} />
      </Animated.View>

      {/* Back — barcode */}
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          styles.backFace,
          { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder },
          backAnimStyle,
        ]}
      >
        <BarcodeDisplay barcode={pass.barcode!} />
        <Text style={[styles.flipHint, { color: colors.text.tertiary }]}>Tap to flip back</Text>
      </Animated.View>
    </TouchableOpacity>
  );
}

export default function BoardingPassDetailScreen() {
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { boardingPasses, isLoading, isError, refetch, deletePass, updatePass } = useBoardingPasses();

  const pass = boardingPasses.find((p) => p.id === id);

  const handleBack = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.back();
  }, []);

  const handleEdit = useCallback(() => {
    if (!requireOnline()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/(wallet)/boarding-pass/add?id=${id}`);
  }, [id]);

  const handleDelete = useCallback(() => {
    if (!requireOnline()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      'Delete boarding pass',
      'Are you sure you want to delete this boarding pass?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            if (pass) {
              deletePass.mutate(pass.id, {
                onSuccess: () => router.back(),
              });
            }
          },
        },
      ],
    );
  }, [pass, deletePass]);

  // Smart import (spec 2026-12-11): the email's changes, suggestions, cancellations and possible duplicates.
  const [historyOpen, setHistoryOpen] = useState(false);
  const handleImportUpdate = useCallback((patch: Record<string, unknown>) => {
    if (!id) return;
    const fields = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null && k !== 'cancelledByImport' && k !== 'possibleDuplicateOf' ? deleteField() : v]));
    updatePass.mutate({ id, ...fields } as never, {
      onError: () => Alert.alert("That didn't save", 'Check your connection and try again.'),
    });
  }, [id, updatePass]);
  const queryClient = useQueryClient();
  const handleMerge = useCallback((otherId: string) => {
    const self = boardingPasses.find((x) => x.id === id);
    const other = boardingPasses.find((x) => x.id === otherId);
    if (!self || !other) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // The one with more filled in is kept, whichever screen asks (same rule as the wallet's review).
    const { keepId, dropId } = mergeOrder(self, other);
    mergeBookings('boarding_pass', keepId, dropId)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['boardingPasses'] });
        queryClient.invalidateQueries({ queryKey: ['tripBookings'] });
        if (keepId !== id) router.replace(`/(wallet)/boarding-pass/${keepId}`);
      })
      .catch(() => Alert.alert("We couldn't merge those", 'Check your connection and try again.'));
  }, [id, boardingPasses, queryClient]);
  const handleOpenOther = useCallback((otherId: string) => router.push(`/(wallet)/boarding-pass/${otherId}`), []);

  // Opened cold from a notification or the widget, the list isn't here yet: that isn't "not found".
  if (!pass && (isLoading || isError)) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
        <WalletHeader title="Boarding pass" onBack={handleBack} />
        {isLoading ? (
          <View style={{ paddingHorizontal: 20, paddingTop: 16 }}><SkeletonCard height={200} radius={20} /></View>
        ) : (
          <View style={styles.centered}><LoadErrorState title="Couldn't load this pass" onRetry={refetch} /></View>
        )}
      </View>
    );
  }

  if (!pass) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
        <WalletHeader title="Boarding pass" onBack={handleBack} />
        <View style={styles.centered}>
          <EmptyState
            icon={AirplaneTilt}
            title="This pass isn't here"
            description="It may have been deleted or the link is out of date."
            actionLabel="Back to wallet"
            onAction={handleBack}
            actionHaptic="none"
          />
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <WalletHeader title="Boarding pass" onBack={handleBack} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ paddingTop: Spacing['4'], paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Pass card — flippable when barcode exists */}
        {pass.barcode ? (
          <View style={styles.flipWrapper}>
            <FlippableCard pass={pass} />
          </View>
        ) : (
          <BoardingPassCard pass={pass} onPress={() => {}} />
        )}

        {/* Day-of assistant (spec 2026-11-01): leave-by (Pro) and the airline's check-in page. */}
        <CheckInButton pass={pass} style={styles.tripBlock} />

        {/* Apple Wallet (spec 2026-10-22): Apple's own button, right under the pass people show at the gate. */}
        <AddToAppleWallet passId={pass.id} style={styles.tripBlock} />
        <AddToGoogleWallet passId={pass.id} style={styles.tripBlock} />

        {/* Why this pass never changes status on a free account. Renders
            nothing for paid users. Sits directly under the pass, where the
            question occurs, rather than beside the edit/delete actions. */}
        <FlightStatusUpsell />

        {pass.source === 'email' && <View style={styles.tripBlock}><FromEmail /></View>}
        {importedLine(pass) ? (
          <TouchableOpacity onPress={() => setHistoryOpen(true)} accessibilityRole="button" style={styles.importLine}>
            <Text style={[styles.importLineText, { color: colors.text.tertiary }]}>{importedLine(pass)} · See changes</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.tripBlock}>
          <ImportBanners kind="boarding_pass" booking={pass} onUpdate={handleImportUpdate} onRemove={handleDelete} onOpenOther={handleOpenOther} onMerge={handleMerge} />
        </View>
        <ImportHistorySheet
          visible={historyOpen}
          history={pass.importHistory ?? []}
          onUndo={(i) => { const p = undoPatch(pass, i); if (p) handleImportUpdate(p); }}
          onClose={() => setHistoryOpen(false)}
        />

        {/* Which trip it's for (Pro): the suggestion card, then the Trip row. */}
        <View style={styles.tripBlock}>
          <TripSuggestionCard kind="boarding_pass" item={pass} />
          <BookingTripRow kind="boarding_pass" item={pass} />
          <CalendarSwitchRow kind="boarding_pass" item={pass} />
        </View>

        {/* Edit button */}
        <TouchableOpacity
          style={[
            styles.editButton,
            { backgroundColor: colors.background.card, borderColor: colors.background.cardBorder },
          ]}
          onPress={handleEdit}
          activeOpacity={0.8}
        >
          <Text style={[styles.editButtonText, { color: colors.text.primary }]}>
            Edit boarding pass
          </Text>
        </TouchableOpacity>

        {/* Delete button */}
        <TouchableOpacity
          style={[styles.deleteButton, { borderColor: colors.semantic.error }]}
          onPress={handleDelete}
          activeOpacity={0.8}
        >
          <Text style={[styles.deleteButtonText, { color: colors.semantic.error }]}>
            Delete boarding pass
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  importLine: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing['4'] },
  importLineText: { fontSize: FontSize.sm },
  tripBlock: { marginHorizontal: Spacing['4'], marginTop: Spacing['4'] },
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  flipWrapper: {
    marginHorizontal: Spacing['4'],
    marginBottom: Spacing['4'],
    height: CARD_HEIGHT,
  },
  flipContainer: {
    width: '100%',
  },
  backFace: {
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing['3'],
    padding: Spacing['4'],
  },
  flipHint: {
    fontSize: FontSize.xs,
    letterSpacing: 0.5,
  },
  editButton: {
    marginHorizontal: Spacing['4'],
    marginTop: Spacing['4'],
    borderWidth: 1,
    borderRadius: BorderRadius.xl,
    paddingVertical: Spacing['4'],
    alignItems: 'center',
  },
  editButtonText: {
    fontSize: FontSize.base,
    fontWeight: FontWeight.semiBold,
  },
  deleteButton: {
    marginHorizontal: Spacing['4'],
    marginTop: Spacing['3'],
    borderWidth: 1,
    borderRadius: BorderRadius.xl,
    paddingVertical: Spacing['4'],
    alignItems: 'center',
  },
  deleteButtonText: {
    fontSize: FontSize.base,
    fontWeight: FontWeight.semiBold,
  },
  centered: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
