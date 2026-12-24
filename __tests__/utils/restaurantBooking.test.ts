import { openTableUrl, reservePartner, takesReservations } from '@/utils/restaurantBooking';

describe('reservePartner', () => {
  it('is OpenTable in the US and Canada, however the code is written', () => {
    expect(['US', 'CA', 'us'].map(reservePartner)).toEqual(['opentable', 'opentable', 'opentable']);
  });

  it('is nobody elsewhere or when the country is unknown', () => {
    expect(['FR', 'MX', '', null, undefined].map(reservePartner)).toEqual([null, null, null, null, null]);
  });
});

describe('takesReservations', () => {
  it('leaves out the places people walk into', () => {
    const walkIn = ['cafe', 'coffee_shop', 'bakery', 'fast_food_restaurant', 'ice_cream_shop', 'sandwich_shop', 'bar', 'pub'];
    expect(walkIn.filter(takesReservations)).toEqual([]);
  });

  it('counts restaurants, and a place whose type is not known yet', () => {
    expect(['restaurant', 'italian_restaurant', null, undefined].map(takesReservations)).toEqual([true, true, true, true]);
  });
});

describe('openTableUrl', () => {
  const term = (url: string) => new URL(url).searchParams.get('term');

  it('searches OpenTable for the text', () => {
    const url = openTableUrl('Zuni Cafe, San Francisco', null);
    expect(url).toMatch(/^https:\/\/www\.opentable\.com\/s\?term=/);
    expect(term(url)).toBe('Zuni Cafe, San Francisco');
  });

  it.each(['Girl & the Goat', 'Café Boulud', 'Smith, Jones + Co. #1', '100% Kitchen'])('keeps %s whole', (name) => {
    const url = openTableUrl(name, null);
    expect(url).not.toContain(' ');
    expect(term(url)).toBe(name);
  });

  it('goes through the partner template when there is one', () => {
    const url = openTableUrl('Girl & the Goat, Chicago', 'https://tp.test/r?u={url}');
    const target = new URL(url).searchParams.get('u')!;
    expect(url).toMatch(/^https:\/\/tp\.test\//);
    expect(term(target)).toBe('Girl & the Goat, Chicago');
  });
});
