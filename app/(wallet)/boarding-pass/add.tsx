import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TextInput,
  Alert,
} from 'react-native';
import { useState, useCallback, useEffect } from 'react';
import { router, useLocalSearchParams } from 'expo-router';
import { useBookingMatch } from '@/hooks/useBookingMatch';
import { toCalendarDate } from '@/utils/calendarDate';
import { draftPlaceFields, flightPlaceFields, withoutDraftPlace } from '@/utils/walletLink';
import * as Haptics from 'expo-haptics';
import { arrayUnion, deleteField } from 'firebase/firestore';
import { editedFields } from '@/utils/importHistory';
import { useTheme } from '@/hooks/useTheme';
import { WalletHeader } from '@/components/wallet/WalletHeader';
import { DateField } from '@/components/wallet/DateField';
import { Button } from '@/components/ui/Button';
import { useAuthStore } from '@/stores/useAuthStore';
import { maybePromptForPush } from '@/services/push';
import { useImportDraftStore } from '@/stores/useImportDraftStore';
import { useBoardingPasses } from '@/hooks/useBoardingPasses';
import { combineDateAndTime } from '@/utils/date';
import { instantFromPickers, pickerDateFor } from '@/utils/airportTime';
import { FontSize, FontWeight } from '@/constants/typography';
import { Spacing, BorderRadius } from '@/constants/spacing';
import type { BoardingPass } from '@/types';
import { useWalletAllowance } from '@/hooks/useWalletAllowance';
import { requireOnline } from '@/services/offline';
import { KeyboardLift } from '@/components/ui/KeyboardLift';

interface FormState {
  airline: string;
  flightNumber: string;
  origin: string;
  originCity: string;
  destination: string;
  destinationCity: string;
  seat: string;
  gate: string;
  terminal: string;
}

const INITIAL_FORM: FormState = {
  airline: '',
  flightNumber: '',
  origin: '',
  originCity: '',
  destination: '',
  destinationCity: '',
  seat: '',
  gate: '',
  terminal: '',
};

export default function AddBoardingPassScreen() {
  const { colors } = useTheme();
  const { user } = useAuthStore();
  const tier = useAuthStore((s) => s.tier);
  const { boardingPasses, addPass, updatePass } = useBoardingPasses();
  const { id, draft: draftParam } = useLocalSearchParams<{ id?: string; draft?: string }>();
  const draft = useImportDraftStore((s) => s.draft);
  const clearDraft = useImportDraftStore((s) => s.clearDraft);

  const isEditMode = !!id;
  // Free plan: two wallet items in total (utils/proFeatures). Edits are always allowed.
  const allowance = useWalletAllowance();
  const existing = id ? boardingPasses.find((p) => p.id === id) : undefined;

  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [departureDate, setDepartureDate] = useState<Date | null>(null);
  const [departureTime, setDepartureTime] = useState<Date | null>(null);
  // The import draft is cleared once it fills the form, so its place fields are kept here for the save.
  const [draftPlace, setDraftPlace] = useState<Record<string, string>>({});
  const { afterSave } = useBookingMatch();

  useEffect(() => {
    if (!existing) return;
    setForm({
      airline: existing.airline,
      flightNumber: existing.flightNumber,
      origin: existing.origin,
      originCity: existing.originCity,
      destination: existing.destination,
      destinationCity: existing.destinationCity,
      seat: existing.seat ?? '',
      gate: existing.gate ?? '',
      terminal: existing.terminal ?? '',
    });
    // The pickers show the time printed on the pass (the origin airport's clock), not the phone's.
    const existingDeparture = pickerDateFor(existing.departureTime, existing.origin) ?? new Date(existing.departureTime);
    setDepartureDate(existingDeparture);
    setDepartureTime(existingDeparture);
  }, [existing]);

  useEffect(() => {
    if (draftParam !== 'true' || !draft || draft.kind !== 'boarding_pass') return;
    setForm((prev) => ({
      ...prev,
      airline: draft.fields.airline ?? prev.airline,
      flightNumber: draft.fields.flightNumber ?? prev.flightNumber,
      origin: draft.fields.origin ?? prev.origin,
      originCity: draft.fields.originCity ?? prev.originCity,
      destination: draft.fields.destination ?? prev.destination,
      destinationCity: draft.fields.destinationCity ?? prev.destinationCity,
      seat: draft.fields.seat ?? prev.seat,
      gate: draft.fields.gate ?? prev.gate,
      terminal: draft.fields.terminal ?? prev.terminal,
    }));
    if (draft.fields.departureTime) {
      const d = pickerDateFor(draft.fields.departureTime, draft.fields.origin) ?? new Date(draft.fields.departureTime);
      setDepartureDate(d);
      setDepartureTime(d);
    }
    setDraftPlace(draftPlaceFields(draft));
    clearDraft();
  }, [draftParam, draft, clearDraft]);

  const updateField = useCallback((field: keyof FormState, value: string) => {
    setForm((prev) => ({ ...prev, [field]: value }));
    // A city typed over the import's guess replaces it.
    if (field === 'destinationCity') setDraftPlace((p) => withoutDraftPlace(p, 'city'));
  }, []);

  const handleDepartureDate = useCallback((d: Date | null) => {
    setDepartureDate(d);
    setDraftPlace((p) => withoutDraftPlace(p, 'date'));
  }, []);

  const handleSubmit = useCallback(() => {
    if (!requireOnline()) return;
    if (!form.airline.trim() || !form.flightNumber.trim() || !form.origin.trim() || !form.destination.trim()) {
      Alert.alert('Missing details', 'Fill in airline, flight number, origin, and destination.');
      return;
    }
    if (!user?.uid) {
      Alert.alert('Not signed in');
      return;
    }

    const departureTimeIso =
      departureDate && departureTime
        ? instantFromPickers(departureDate, departureTime, form.origin) ?? combineDateAndTime(departureDate, departureTime)
        : new Date().toISOString();

    const baseFields = {
      airline: form.airline.trim(),
      flightNumber: form.flightNumber.trim().toUpperCase(),
      origin: form.origin.trim().toUpperCase(),
      originCity: form.originCity.trim(),
      destination: form.destination.trim().toUpperCase(),
      destinationCity: form.destinationCity.trim(),
      departureTime: departureTimeIso,
    };

    if (isEditMode && id) {
      // Edit mode uses deleteField() for blanked optional fields so clearing
      // seat/gate/terminal actually clears them in Firestore, rather than
      // omitting the key (which would leave the prior value untouched).
      const editFields: Record<string, unknown> = {
        ...baseFields,
        seat: form.seat.trim() || deleteField(),
        // Keep where and when in step with the edit — matching and the trip page read these first.
        placeCity: flightPlaceFields(form.destinationCity, departureDate).placeCity ?? deleteField(),
        localDate: flightPlaceFields(form.destinationCity, departureDate).localDate ?? deleteField(),
        gate: form.gate.trim() || deleteField(),
        terminal: form.terminal.trim() || deleteField(),
      };
      // Smart import (spec 2026-12-11): fields the person changed by hand — imports suggest instead of overwriting them.
      const changedByHand = existing
        ? editedFields(existing as unknown as Record<string, unknown>,
            Object.fromEntries(Object.entries(editFields).map(([k, v]) => [k, typeof v === 'string' || typeof v === 'number' ? v : ''])),
            ['seat', 'gate', 'terminal', 'departureTime', 'origin', 'destination', 'originCity', 'destinationCity'])
        : [];
      if (changedByHand.length) editFields.userEdited = arrayUnion(...changedByHand);

      updatePass.mutate(
        { id, ...editFields } as Partial<BoardingPass> & { id: string },
        {
          onSuccess: () => router.back(),
          onError: () => Alert.alert('Save failed', "The pass didn't save. Try again."),
        },
      );
    } else {
      if (!allowance.canAdd) {
        allowance.openPaywall();
        return;
      }
      addPass.mutate(
        {
          ownerUid: user.uid,
          ...baseFields,
          ...(form.seat.trim() ? { seat: form.seat.trim() } : {}),
          ...(form.gate.trim() ? { gate: form.gate.trim() } : {}),
          ...(form.terminal.trim() ? { terminal: form.terminal.trim() } : {}),
          status: 'upcoming',
          createdAt: new Date().toISOString(),
          // Where and when, for matching it to a trip (Pro; bookingMatch.ts).
          ...(form.destinationCity.trim() ? { placeCity: form.destinationCity.trim() } : {}),
          ...(departureDate ? { localDate: toCalendarDate(departureDate) } : {}),
          ...draftPlace,
        },
        {
          onSuccess: (newId) => {
            router.back();
            afterSave('boarding_pass', newId);
            // The moment flight alerts become worth something to this user.
            // Pro-gated inside: checkFlightStatus skips free tiers, so asking
            // a free user here would promise a notification they can't get.
            maybePromptForPush(user.uid, tier, 'boarding_pass_added');
          },
          onError: () => Alert.alert('Save failed', "The pass didn't save. Try again."),
        },
      );
    }
  }, [form, user, tier, departureDate, departureTime, isEditMode, id, updatePass, addPass, allowance, draftPlace, afterSave, existing]);

  const inputStyle = [
    styles.input,
    {
      backgroundColor: colors.background.card,
      borderColor: colors.background.cardBorder,
      color: colors.text.primary,
    },
  ];

  const labelStyle = [styles.label, { color: colors.text.secondary }];

  const handleBack = useCallback(() => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    router.back();
  }, []);

  const isPending = addPass.isPending || updatePass.isPending;

  return (
    <View
      style={[styles.container, { backgroundColor: colors.background.primary }]}
    >
      <WalletHeader
        title={isEditMode ? 'Edit boarding pass' : 'Add boarding pass'}
        onBack={handleBack}
      />

      <KeyboardLift>
      <ScrollView
        // iOS insets the content by the keyboard and scrolls the focused field
        // into view — padding the whole screen instead left fields low on the
        // form (Additional preferences) typed into behind the keyboard.
        automaticallyAdjustKeyboardInsets
        keyboardDismissMode="on-drag"
        style={styles.scroll}
        contentContainerStyle={{ padding: Spacing['4'], paddingBottom: 100 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* Airline */}
        <Text style={labelStyle}>Airline</Text>
        <TextInput
          style={inputStyle}
          value={form.airline}
          onChangeText={(v) => updateField('airline', v)}
          placeholder="e.g. Delta Air Lines"
          placeholderTextColor={colors.text.tertiary}
          autoCapitalize="words"
        />

        {/* Flight Number */}
        <Text style={labelStyle}>Flight number</Text>
        <TextInput
          style={inputStyle}
          value={form.flightNumber}
          onChangeText={(v) => updateField('flightNumber', v)}
          placeholder="e.g. DL405"
          placeholderTextColor={colors.text.tertiary}
          autoCapitalize="characters"
        />

        {/* Origin row */}
        <View style={styles.row}>
          <View style={styles.rowItem}>
            <Text style={labelStyle}>Origin (IATA)</Text>
            <TextInput
              style={inputStyle}
              value={form.origin}
              onChangeText={(v) => updateField('origin', v)}
              placeholder="e.g. JFK"
              placeholderTextColor={colors.text.tertiary}
              autoCapitalize="characters"
              maxLength={3}
            />
          </View>
          <View style={styles.rowItem}>
            <Text style={labelStyle}>Origin city</Text>
            <TextInput
              style={inputStyle}
              value={form.originCity}
              onChangeText={(v) => updateField('originCity', v)}
              placeholder="e.g. New York"
              placeholderTextColor={colors.text.tertiary}
              autoCapitalize="words"
            />
          </View>
        </View>

        {/* Destination row */}
        <View style={styles.row}>
          <View style={styles.rowItem}>
            <Text style={labelStyle}>Destination (IATA)</Text>
            <TextInput
              style={inputStyle}
              value={form.destination}
              onChangeText={(v) => updateField('destination', v)}
              placeholder="e.g. LHR"
              placeholderTextColor={colors.text.tertiary}
              autoCapitalize="characters"
              maxLength={3}
            />
          </View>
          <View style={styles.rowItem}>
            <Text style={labelStyle}>Destination city</Text>
            <TextInput
              style={inputStyle}
              value={form.destinationCity}
              onChangeText={(v) => updateField('destinationCity', v)}
              placeholder="e.g. London"
              placeholderTextColor={colors.text.tertiary}
              autoCapitalize="words"
            />
          </View>
        </View>

        {/* Departure date & time */}
        <View style={styles.row}>
          <View style={styles.rowItem}>
            <DateField
              label="Departure date"
              value={departureDate}
              onChange={handleDepartureDate}
              mode="date"
              placeholder="Select date"
            />
          </View>
          <View style={styles.rowItem}>
            <DateField
              label="Departure time"
              value={departureTime}
              onChange={setDepartureTime}
              mode="time"
              placeholder="Select time"
            />
          </View>
        </View>

        {/* Seat, Gate & Terminal row */}
        <View style={styles.row}>
          <View style={styles.rowItem}>
            <Text style={labelStyle}>Seat</Text>
            <TextInput
              style={inputStyle}
              value={form.seat}
              onChangeText={(v) => updateField('seat', v)}
              placeholder="e.g. 14A"
              placeholderTextColor={colors.text.tertiary}
              autoCapitalize="characters"
            />
          </View>
          <View style={styles.rowItem}>
            <Text style={labelStyle}>Gate</Text>
            <TextInput
              style={inputStyle}
              value={form.gate}
              onChangeText={(v) => updateField('gate', v)}
              placeholder="e.g. B22"
              placeholderTextColor={colors.text.tertiary}
              autoCapitalize="characters"
            />
          </View>
          <View style={styles.rowItem}>
            <Text style={labelStyle}>Terminal</Text>
            <TextInput
              style={inputStyle}
              value={form.terminal}
              onChangeText={(v) => updateField('terminal', v)}
              placeholder="e.g. 4"
              placeholderTextColor={colors.text.tertiary}
              autoCapitalize="characters"
            />
          </View>
        </View>

        {/* Submit */}
        <Button
          label={isEditMode ? 'Save changes' : 'Add boarding pass'}
          onPress={handleSubmit}
          loading={isPending}
          disabled={isPending}
          variant="primary"
          size="lg"
          fullWidth
          style={styles.submitButton}
        />
      </ScrollView>
      </KeyboardLift>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scroll: { flex: 1 },
  label: {
    fontSize: FontSize.sm,
    fontWeight: FontWeight.medium,
    marginBottom: Spacing['1'],
    marginTop: Spacing['4'],
  },
  input: {
    borderWidth: 1,
    borderRadius: BorderRadius.md,
    paddingHorizontal: Spacing['4'],
    paddingVertical: Spacing['3'],
    fontSize: FontSize.base,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing['3'],
  },
  rowItem: {
    flex: 1,
  },
  submitButton: {
    marginTop: Spacing['6'],
  },
});
