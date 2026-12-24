/**
 * Open in Maps (owner, 2026-11-08): directions to a stop or place. Only its position, name and Google place id go in
 * the link; nothing is sent to us. Google's universal link opens the Google Maps app when it's installed. Pure.
 */
type Target = { name: string; lat: number; lng: number; placeId?: string | null };

export const appleMapsUrl = (t: Target) => `https://maps.apple.com/?daddr=${t.lat},${t.lng}&q=${encodeURIComponent(t.name)}`;

export function googleMapsUrl(t: Target): string {
  const p = new URLSearchParams({ api: '1', destination: `${t.lat},${t.lng}` });
  if (t.placeId) p.set('destination_place_id', t.placeId);
  return `https://www.google.com/maps/dir/?${p.toString()}`;
}

/** A place's own page: searching near its position finds the business, whose card has call, website and hours. */
export const appleMapsPlaceUrl = (t: Target) => (t.name.trim()
  ? `https://maps.apple.com/?q=${encodeURIComponent(t.name.trim())}&sll=${t.lat},${t.lng}`
  : `https://maps.apple.com/?ll=${t.lat},${t.lng}`);

export function googleMapsPlaceUrl(placeId: string | null | undefined, name: string): string {
  const query = encodeURIComponent(name.trim());
  // query_place_id pins the exact place; without an id Maps still resolves a
  // name search, which is the best available for a Mapbox-grounded stop.
  return placeId
    ? `https://www.google.com/maps/search/?api=1&query=${query}&query_place_id=${encodeURIComponent(placeId)}`
    : `https://www.google.com/maps/search/?api=1&query=${query}`;
}

/** An iPhone without Google Maps gets Apple Maps: Google's web page there mostly asks people to install its app. */
export const mapsChoice = (os: string, hasGoogleMaps: boolean): 'apple' | 'google' | 'ask' =>
  os !== 'ios' ? 'google' : hasGoogleMaps ? 'ask' : 'apple';
