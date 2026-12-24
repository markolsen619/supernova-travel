/**
 * Hands a place to a maps app, never to a web page (utils/directions). An iPhone with both Apple Maps and Google Maps
 * asks which; one without Google Maps goes straight to Apple Maps. Android goes to Google Maps.
 */
import { ActionSheetIOS, Linking, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { appleMapsPlaceUrl, appleMapsUrl, googleMapsPlaceUrl, googleMapsUrl, mapsChoice } from '@/utils/directions';

interface Target { name: string; lat: number; lng: number; placeId?: string | null }

/** Needs `comgooglemaps` in app.json's LSApplicationQueriesSchemes; without it iOS always answers no. */
const hasGoogleMaps = () => (Platform.OS === 'ios' ? Linking.canOpenURL('comgooglemaps://').catch(() => false) : Promise.resolve(true));

async function openInMaps(title: string, apple: string, google: string): Promise<void> {
  Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  const open = (url: string) => { Linking.openURL(url).catch(() => {}); };
  const choice = mapsChoice(Platform.OS, await hasGoogleMaps());
  if (choice === 'google') return open(google);
  if (choice === 'apple') return open(apple);
  ActionSheetIOS.showActionSheetWithOptions(
    { title, options: ['Apple Maps', 'Google Maps', 'Cancel'], cancelButtonIndex: 2 },
    (i) => {
      if (i === 0) open(apple);
      if (i === 1) open(google);
    },
  );
}

export function openDirections(t: Target): void {
  void openInMaps(`Directions to ${t.name}`, appleMapsUrl(t), googleMapsUrl(t));
}

/** The place's own card, to call, see hours or reserve. */
export function openPlaceInMaps(t: Target): void {
  void openInMaps(t.name, appleMapsPlaceUrl(t), googleMapsPlaceUrl(t.placeId, t.name));
}
