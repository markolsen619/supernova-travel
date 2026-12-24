import { bookingCountry, bookingSearchText, buildBookingAction } from '@/utils/bookingLinks';

const hotel = {
  type: 'hotel' as const,
  placeId: 'ChIJhotel',
  name: 'Hotel Lisboa',
  checkIn: '2026-10-15',
  checkOut: '2026-10-21',
  affiliateId: 'AID123',
};

describe('bookingSearchText', () => {
  it('adds the city so a chain name finds the right property', () => {
    expect(bookingSearchText('Hyatt Regency Mission Bay', 'San Diego')).toBe('Hyatt Regency Mission Bay, San Diego');
  });

  it('does not repeat a city the name already carries', () => {
    expect(bookingSearchText('Hotel Lisboa Plaza', 'Lisboa')).toBe('Hotel Lisboa Plaza');
  });

  it('uses the name alone when the city is unknown', () => {
    expect(bookingSearchText(' The Dana ', null)).toBe('The Dana');
  });
});

describe('buildBookingAction — hotels', () => {
  it('searches for the hotel in its city', () => {
    const url = buildBookingAction({ ...hotel, name: 'Hyatt Regency Mission Bay', near: 'San Diego' })!.url;
    expect(new URL(url).searchParams.get('ss')).toBe('Hyatt Regency Mission Bay, San Diego');
  });

  it('sends hotels to Booking.com with the trip dates', () => {
    const action = buildBookingAction(hotel)!;
    expect(action.url).toContain('booking.com');
    expect(action.url).toContain('checkin=2026-10-15');
    expect(action.url).toContain('checkout=2026-10-21');
  });

  it('includes the affiliate id when one is configured', () => {
    expect(buildBookingAction(hotel)!.url).toContain('aid=AID123');
  });

  it('still produces a working link with no affiliate id', () => {
    // The feature must not be dead before the partner account exists.
    const action = buildBookingAction({ ...hotel, affiliateId: null })!;
    expect(action.url).toContain('booking.com');
    expect(action.url).not.toContain('aid=');
  });

  it('omits dates when the trip has none', () => {
    const action = buildBookingAction({ ...hotel, checkIn: null, checkOut: null })!;
    expect(action.url).not.toContain('checkin=');
  });

  it('names the destination in the label so it is clear this leaves the app', () => {
    expect(buildBookingAction(hotel)!.label).toMatch(/Booking\.com/);
  });

  it('url-encodes a name with spaces and accents', () => {
    const action = buildBookingAction({ ...hotel, name: 'Hôtel de Ville & Spa' })!;
    expect(action.url).not.toContain(' ');
    expect(action.url).toContain('H%C3%B4tel');
  });
});

describe('buildBookingAction — restaurants and activities', () => {
  it('sends a restaurant to its Google Maps entry', () => {
    // Maps carries the place's own reserve / call / website actions, which we
    // would otherwise have to pay a pricier Places SKU to fetch ourselves.
    const action = buildBookingAction({
      type: 'restaurant', placeId: 'ChIJfood', name: 'Cervejaria Ramiro',
      checkIn: null, checkOut: null, affiliateId: null,
    })!;
    expect(action.url).toContain('google.com/maps');
    expect(action.url).toContain('ChIJfood');
  });

  it('sends an activity to Maps too', () => {
    expect(
      buildBookingAction({
        type: 'activity', placeId: 'ChIJmuseum', name: 'Museu',
        checkIn: null, checkOut: null, affiliateId: null,
      })!.url,
    ).toContain('google.com/maps');
  });

  it('falls back to a name search when the stop has no Google place id', () => {
    // Mapbox-grounded stops have coordinates but no placeId.
    const action = buildBookingAction({
      type: 'restaurant', placeId: '', name: 'Tasca do Chico',
      checkIn: null, checkOut: null, affiliateId: null,
    })!;
    expect(action.url).toContain('Tasca');
    expect(action.url).not.toContain('query_place_id');
  });
});

describe('buildBookingAction — a table in the US and Canada', () => {
  const zuni = {
    type: 'restaurant' as const, placeId: 'ChIJzuni', name: 'Zuni Cafe', near: 'San Francisco', countryCode: 'US',
    checkIn: null, checkOut: null, affiliateId: null,
  };

  it('offers a table on OpenTable, with Google Maps kept as the way to call', () => {
    expect(buildBookingAction(zuni)).toEqual({
      label: 'Reserve a table · OpenTable',
      url: 'https://www.opentable.com/s?term=Zuni+Cafe%2C+San+Francisco',
      fallback: {
        label: 'Not on OpenTable? Call or see it on Google Maps',
        url: 'https://www.google.com/maps/search/?api=1&query=Zuni%20Cafe&query_place_id=ChIJzuni',
      },
    });
  });

  it('works the same in Canada', () => {
    expect(buildBookingAction({ ...zuni, name: 'Alo', near: 'Toronto', countryCode: 'CA' })!.url).toContain('opentable.com');
  });

  it.each([['France', 'FR'], ['an unknown country', null]])('stays on Google Maps in %s, with no second link', (_, countryCode) => {
    const action = buildBookingAction({ ...zuni, countryCode })!;
    expect(action.label).toBe('Reserve or call');
    expect(action.url).toContain('google.com/maps');
    expect(action.fallback).toBeUndefined();
  });

  it('stays on Google Maps for a cafe, which takes no reservations', () => {
    expect(buildBookingAction({ ...zuni, primaryType: 'cafe' })!.label).toBe('Reserve or call');
  });

  it('stays on Google Maps when the place has no name to search for', () => {
    expect(buildBookingAction({ ...zuni, name: ' ' })!.url).toContain('google.com/maps');
  });

  it('a stop typed by hand, with no place id, still gets both links by name', () => {
    const action = buildBookingAction({ ...zuni, placeId: '' })!;
    expect(action.label).toBe('Reserve a table · OpenTable');
    expect(action.fallback!.url).toMatch(/google\.com\/maps\/search\/\?api=1&query=Zuni%20Cafe/);
    expect(action.fallback!.url).not.toContain('query_place_id');
  });

  it('carries the partner tag when there is one', () => {
    expect(buildBookingAction({ ...zuni, openTableTemplate: 'https://tp.test/r?u={url}' })!.url).toMatch(/^https:\/\/tp\.test\//);
  });

  it('leaves hotels and sights with one link', () => {
    const partnerIds = { gygPartnerId: null, viatorPid: null, viatorMcid: null };
    const sight = buildBookingAction({ ...zuni, type: 'activity', partnerIds })!;
    expect([buildBookingAction({ ...hotel, countryCode: 'US' })!.fallback, sight.fallback]).toEqual([undefined, undefined]);
    expect(sight.label).toContain('Viator');
  });
});

describe('bookingCountry', () => {
  it('uses the place’s own country first, for a stop across the border from its city', () => {
    expect(bookingCountry('restaurant', 'CA', 'US')).toBe('CA');
  });

  it('uses the city’s country for a restaurant saved without one', () => {
    expect(bookingCountry('restaurant', null, 'US')).toBe('US');
    expect(bookingCountry('restaurant', '', 'US')).toBe('US');
  });

  it('leaves other stops as they were: only the place’s own', () => {
    expect(bookingCountry('activity', null, 'US')).toBeNull();
  });

  it('is unknown when neither has one', () => {
    expect(bookingCountry('restaurant', null, null)).toBeNull();
  });
});

describe('buildBookingAction — nothing to book', () => {
  it('returns null for free time', () => {
    expect(
      buildBookingAction({ type: 'free', placeId: 'x', name: 'Beach', checkIn: null, checkOut: null, affiliateId: null }),
    ).toBeNull();
  });

  it('returns null for a flight', () => {
    // A boarding pass is already booked by the time it is in an itinerary.
    expect(
      buildBookingAction({ type: 'flight', placeId: 'x', name: 'TP204', checkIn: null, checkOut: null, affiliateId: null }),
    ).toBeNull();
  });

  it('returns null when there is neither a place id nor a name', () => {
    expect(
      buildBookingAction({ type: 'restaurant', placeId: '', name: '   ', checkIn: null, checkOut: null, affiliateId: null }),
    ).toBeNull();
  });
});
