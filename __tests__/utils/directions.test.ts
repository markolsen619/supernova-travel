import { appleMapsPlaceUrl, appleMapsUrl, googleMapsPlaceUrl, googleMapsUrl, mapsChoice } from '@/utils/directions';

describe('directions links (owner, 2026-11-08: Open in Maps)', () => {
  const p = { name: 'Sensō-ji', lat: 35.7148, lng: 139.7967, placeId: 'ChIJ8T1GpMGOGGARDYGSgpooDWw' };
  it('Apple Maps: directions to the position, labelled with the name', () => {
    expect(appleMapsUrl(p)).toBe('https://maps.apple.com/?daddr=35.7148,139.7967&q=Sens%C5%8D-ji');
  });
  it('Google Maps: the universal directions link, with the Google place when we have one', () => {
    expect(googleMapsUrl(p)).toBe('https://www.google.com/maps/dir/?api=1&destination=35.7148%2C139.7967&destination_place_id=ChIJ8T1GpMGOGGARDYGSgpooDWw');
    expect(googleMapsUrl({ ...p, placeId: null })).toBe('https://www.google.com/maps/dir/?api=1&destination=35.7148%2C139.7967');
  });
});

describe('a place’s own page in a maps app (owner, 2026-12-24)', () => {
  const p = { name: 'Licorería Limantour', lat: 19.4199, lng: -99.1626, placeId: 'ChIJbar' };
  it('Apple Maps: finds the business near its position, so its card has call and website', () => {
    expect(appleMapsPlaceUrl(p)).toBe('https://maps.apple.com/?q=Licorer%C3%ADa%20Limantour&sll=19.4199,-99.1626');
  });
  it('Apple Maps: the position alone when there is no name', () => {
    expect(appleMapsPlaceUrl({ ...p, name: ' ' })).toBe('https://maps.apple.com/?ll=19.4199,-99.1626');
  });
  it('Google Maps: the exact place, or a name search without an id', () => {
    expect(googleMapsPlaceUrl('ChIJbar', 'Licorería Limantour')).toContain('query_place_id=ChIJbar');
    expect(googleMapsPlaceUrl('', 'Licorería Limantour')).not.toContain('query_place_id');
  });
});

describe('mapsChoice', () => {
  it('never offers Google Maps on an iPhone without it: its web page only asks people to get the app', () => {
    expect(mapsChoice('ios', false)).toBe('apple');
  });
  it('asks on an iPhone that has both', () => expect(mapsChoice('ios', true)).toBe('ask'));
  it('uses Google Maps on Android', () => expect(mapsChoice('android', false)).toBe('google'));
});
