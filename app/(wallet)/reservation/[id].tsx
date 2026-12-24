import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Alert,
} from 'react-native';
import { useCallback, useState } from 'react';
import { deleteField } from 'firebase/firestore';
import { router, useLocalSearchParams } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { CalendarX } from 'phosphor-react-native';
import { EmptyState } from '@/components/ui/EmptyState';
import { LoadErrorState } from '@/components/ui/LoadErrorState';
import { SkeletonCard } from '@/components/ui/Skeleton';
import { BookingTripRow } from '@/components/wallet/BookingTripRow';
import { FromEmail } from '@/components/wallet/FromEmail';
import { TripSuggestionCard } from '@/components/wallet/TripSuggestionCard';
import { useTheme } from '@/hooks/useTheme';
import { WalletHeader } from '@/components/wallet/WalletHeader';
import { useReservations } from '@/hooks/useReservations';
import { RESERVATION_ICONS } from '@/constants/icons';
import { reservationKind } from '@/utils/bookingDays';
import { TypeIconBubble } from '@/components/ui/TypeIconBubble';
import { ReservationType } from '@/types';
import { formatCalendarDate } from '@/utils/calendarDate';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';
import { requireOnline } from '@/services/offline';
import { CalendarSwitchRow } from '@/components/wallet/CalendarSwitchRow';
import { ImportBanners } from '@/components/wallet/ImportBanners';
import { ImportHistorySheet } from '@/components/wallet/ImportHistorySheet';
import { importedLine, undoPatch } from '@/utils/importHistory';
import { mergeBookings } from '@/services/bookingMerge';
import { mergeOrder } from '@/utils/bookingDuplicates';
import { useQueryClient } from '@tanstack/react-query';

const TYPE_LABELS: Record<ReservationType, string> = {
  hotel: 'Hotel',
  airbnb: 'Airbnb',
  rental_car: 'Rental car',
  restaurant: 'Restaurant',
  activity: 'Activity',
  show: 'Show',
  transit: 'Train, bus or ferry',
};

function formatDate(isoDate?: string): string {
  if (!isoDate) return '—';
  // Calendar date, not an instant — see utils/calendarDate.ts.
  return formatCalendarDate(isoDate, {
    weekday: 'short',
    month: 'long',
    day: 'numeric',
    year: 'numeric',
  });
}

export default function ReservationDetailScreen() {
  const { colors } = useTheme();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { reservations, isLoading, isError, refetch, deleteReservation, updateReservation } = useReservations();

  const reservation = reservations.find((r) => r.id === id);

  const handleBack = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.back();
  }, []);

  const handleEdit = useCallback(() => {
    if (!requireOnline()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.push(`/(wallet)/reservation/add?id=${id}`);
  }, [id]);

  const handleDelete = useCallback(() => {
    if (!requireOnline()) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert(
      'Delete reservation',
      'Are you sure you want to delete this reservation?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            if (id) {
              deleteReservation.mutate(id, {
                onSuccess: () => router.back(),
              });
            }
          },
        },
      ],
    );
  }, [id, deleteReservation]);

  // Smart import (spec 2026-12-11): the email's changes, suggestions, cancellations and possible duplicates.
  const [historyOpen, setHistoryOpen] = useState(false);
  const handleImportUpdate = useCallback((patch: Record<string, unknown>) => {
    if (!id) return;
    // null = "delete this field" (an Undo back to blank), except the markers, which are cleared to null.
    const fields = Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === null && k !== 'cancelledByImport' && k !== 'possibleDuplicateOf' ? deleteField() : v]));
    updateReservation.mutate({ id, ...fields } as never, {
      onError: () => Alert.alert("That didn't save", 'Check your connection and try again.'),
    });
  }, [id, updateReservation]);
  const queryClient = useQueryClient();
  const handleMerge = useCallback((otherId: string) => {
    const self = reservations.find((x) => x.id === id);
    const other = reservations.find((x) => x.id === otherId);
    if (!self || !other) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    // The one with more filled in is kept, whichever screen asks (same rule as the wallet's review).
    const { keepId, dropId } = mergeOrder(self, other);
    mergeBookings('reservation', keepId, dropId)
      .then(() => {
        queryClient.invalidateQueries({ queryKey: ['reservations'] });
        queryClient.invalidateQueries({ queryKey: ['tripBookings'] });
        if (keepId !== id) router.replace(`/(wallet)/reservation/${keepId}`);
      })
      .catch(() => Alert.alert("We couldn't merge those", 'Check your connection and try again.'));
  }, [id, reservations, queryClient]);
  const handleOpenOther = useCallback((otherId: string) => router.push(`/(wallet)/reservation/${otherId}`), []);

  // Opened cold from a notification or the widget, the list isn't here yet: that isn't "not found".
  if (!reservation && (isLoading || isError)) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
        <WalletHeader title="Reservation" onBack={handleBack} />
        {isLoading ? (
          <View style={{ paddingHorizontal: 20, paddingTop: 16 }}><SkeletonCard height={200} radius={20} /></View>
        ) : (
          <View style={styles.centered}><LoadErrorState title="Couldn't load this reservation" onRetry={refetch} /></View>
        )}
      </View>
    );
  }

  if (!reservation) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
        <WalletHeader title="Reservation" onBack={handleBack} />
        <View style={styles.centered}>
          <EmptyState
            icon={CalendarX}
            title="This reservation isn't here"
            description="It may have been deleted or the link is out of date."
            actionLabel="Back to wallet"
            onAction={handleBack}
            actionHaptic="none"
          />
        </View>
      </View>
    );
  }

  const { Icon: TypeIcon, color: typeColor } = RESERVATION_ICONS[reservationKind(reservation)];

  return (
    <View style={[styles.container, { backgroundColor: colors.background.primary }]}>
      <WalletHeader title="Reservation" onBack={handleBack} />

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={{ padding: Spacing['4'], paddingBottom: 100 }}
        showsVerticalScrollIndicator={false}
      >
        {/* Hero card */}
        <View
          style={[
            styles.heroCard,
            {
              backgroundColor: colors.background.card,
              borderColor: colors.background.cardBorder,
            },
          ]}
        >
          <TypeIconBubble Icon={TypeIcon} color={typeColor} bubbleSize={64} iconSize={32} />
          <Text style={[styles.heroTitle, { color: colors.text.primary }]}>
            {reservation.title}
          </Text>
          <View style={[styles.typeBadge, { backgroundColor: `${typeColor}1F` }]}>
            <Text style={[styles.typeBadgeText, { color: typeColor }]}>
              {TYPE_LABELS[reservationKind(reservation)]}
            </Text>
          </View>
        </View>

        {reservation.source === 'email' && <FromEmail />}
        {importedLine(reservation) ? (
          <TouchableOpacity onPress={() => setHistoryOpen(true)} accessibilityRole="button" style={styles.importLine}>
            <Text style={[styles.importLineText, { color: colors.text.tertiary }]}>{importedLine(reservation)} · See changes</Text>
          </TouchableOpacity>
        ) : null}
        <ImportBanners
          kind="reservation"
          booking={reservation}
          onUpdate={handleImportUpdate}
          onRemove={handleDelete}
          onOpenOther={handleOpenOther}
          onMerge={handleMerge}
        />
        <ImportHistorySheet
          visible={historyOpen}
          history={reservation.importHistory ?? []}
          onUndo={(i) => { const p = undoPatch(reservation, i); if (p) handleImportUpdate(p); }}
          onClose={() => setHistoryOpen(false)}
        />

        {/* Which trip it's for (Pro): the suggestion card, then the Trip row. */}
        <TripSuggestionCard kind="reservation" item={reservation} />
        <BookingTripRow kind="reservation" item={reservation} />
        <CalendarSwitchRow kind="reservation" item={reservation} />

        {/* Confirmation code */}
        <View
          style={[
            styles.detailCard,
            {
              backgroundColor: colors.background.card,
              borderColor: colors.background.cardBorder,
            },
          ]}
        >
          <DetailRow
            label="Confirmation code"
            value={reservation.confirmationCode}
            valueStyle={{ color: colors.brand.purple, fontWeight: FontWeight.bold }}
            colors={colors}
            borderColor={colors.background.cardBorder}
          />
          {reservationKind(reservation) === 'transit' ? (
            <>
              {/* A train/bus/ferry: route and times as printed on the ticket. */}
              {reservation.operator ? (
                <DetailRow label="Operator" value={reservation.operator} colors={colors} borderColor={colors.background.cardBorder} />
              ) : null}
              {reservation.fromPlace ? (
                <DetailRow label="From" value={reservation.fromPlace} colors={colors} borderColor={colors.background.cardBorder} />
              ) : null}
              {reservation.toPlace ? (
                <DetailRow label="To" value={reservation.toPlace} colors={colors} borderColor={colors.background.cardBorder} />
              ) : null}
              {reservation.checkIn ? (
                <DetailRow
                  label="Departs"
                  value={[formatDate(reservation.checkIn), reservation.departureLocalTime].filter(Boolean).join(' · ')}
                  colors={colors}
                  borderColor={colors.background.cardBorder}
                />
              ) : null}
              {reservation.arrivalLocalTime ? (
                <DetailRow label="Arrives" value={reservation.arrivalLocalTime} colors={colors} borderColor={colors.background.cardBorder} />
              ) : null}
              {reservation.seat ? (
                <DetailRow label="Seat" value={reservation.seat} colors={colors} borderColor={colors.background.cardBorder} />
              ) : null}
            </>
          ) : (
            <>
              {reservation.checkIn ? (
                <DetailRow label={reservation.type === 'hotel' || reservation.type === 'airbnb' ? 'Check-in' : 'Date'} value={formatDate(reservation.checkIn)} colors={colors} borderColor={colors.background.cardBorder} />
              ) : null}
              {reservation.time ? (
                <DetailRow label="Time" value={reservation.time} colors={colors} borderColor={colors.background.cardBorder} />
              ) : null}
              {reservation.checkOut ? (
                <DetailRow label="Check-out" value={formatDate(reservation.checkOut)} colors={colors} borderColor={colors.background.cardBorder} />
              ) : null}
            </>
          )}
          {reservation.address ? (
            <DetailRow label="Address" value={reservation.address} colors={colors} borderColor={colors.background.cardBorder} />
          ) : null}
          {reservation.notes ? (
            <DetailRow label="Notes" value={reservation.notes} colors={colors} borderColor={colors.background.cardBorder} />
          ) : null}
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
            Edit reservation
          </Text>
        </TouchableOpacity>

        {/* Delete button */}
        <TouchableOpacity
          style={[styles.deleteButton, { borderColor: colors.semantic.error }]}
          onPress={handleDelete}
          activeOpacity={0.8}
        >
          <Text style={[styles.deleteButtonText, { color: colors.semantic.error }]}>
            Delete reservation
          </Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

interface DetailRowProps {
  label: string;
  value: string;
  valueStyle?: object;
  colors: { text: { primary: string; secondary: string; tertiary: string } };
  borderColor: string;
}

function DetailRow({ label, value, valueStyle, colors, borderColor }: DetailRowProps) {
  return (
    <View style={[styles.detailRow, { borderBottomColor: borderColor }]}>
      <Text style={[styles.detailLabel, { color: colors.text.tertiary }]}>{label}</Text>
      <Text style={[styles.detailValue, { color: colors.text.primary }, valueStyle]}>
        {value}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  importLine: { minHeight: 44, justifyContent: 'center', marginBottom: Spacing['2'] },
  importLineText: { fontSize: FontSize.sm },
  container: {
    flex: 1,
  },
  scroll: {
    flex: 1,
  },
  heroCard: {
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    padding: Spacing['6'],
    alignItems: 'center',
    gap: Spacing['3'],
    marginBottom: Spacing['4'],
  },
  heroTitle: {
    fontSize: FontSize.xl,
    fontWeight: FontWeight.bold,
    textAlign: 'center',
  },
  typeBadge: {
    paddingHorizontal: Spacing['3'],
    paddingVertical: Spacing['1'],
    borderRadius: BorderRadius.full,
  },
  typeBadgeText: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
  },
  detailCard: {
    borderRadius: BorderRadius.xl,
    borderWidth: 1,
    marginBottom: Spacing['4'],
    overflow: 'hidden',
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: Spacing['4'],
    paddingVertical: Spacing['4'],
    borderBottomWidth: StyleSheet.hairlineWidth,
    gap: Spacing['3'],
  },
  detailLabel: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
    flex: 0,
    minWidth: 120,
  },
  detailValue: {
    fontSize: FontSize.base,
    flex: 1,
    textAlign: 'right',
  },
  editButton: {
    borderWidth: 1,
    borderRadius: BorderRadius.xl,
    paddingVertical: Spacing['4'],
    alignItems: 'center',
    marginTop: Spacing['2'],
  },
  editButtonText: {
    fontSize: FontSize.base,
    fontWeight: FontWeight.semiBold,
  },
  deleteButton: {
    borderWidth: 1,
    borderRadius: BorderRadius.xl,
    paddingVertical: Spacing['4'],
    alignItems: 'center',
    marginTop: Spacing['3'],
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
