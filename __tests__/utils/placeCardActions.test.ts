import { placeCardActions } from '@/utils/placeCardActions';

const base = { fromTrip: false, scoped: false, hasBooking: false, hasPosition: true };

describe('placeCardActions — one leading button, the rest alike', () => {
  it('a restaurant on a trip: reserve leads, directions and map share a row', () => {
    expect(placeCardActions({ ...base, fromTrip: true, scoped: true, hasBooking: true }))
      .toEqual({ primary: 'book', wide: [], row: ['directions', 'add'] });
  });
  it('a stop with nothing to book has no leading button', () => {
    expect(placeCardActions({ ...base, fromTrip: true, scoped: true })).toEqual({ primary: null, wide: [], row: ['directions', 'add'] });
  });
  it('the globe: planning a trip leads, unless there are tickets', () => {
    expect(placeCardActions(base)).toEqual({ primary: 'plan', wide: [], row: ['directions', 'add'] });
    expect(placeCardActions({ ...base, hasBooking: true })).toEqual({ primary: 'book', wide: ['plan'], row: ['directions', 'add'] });
  });
  it('adding to a trip already open: adding leads, and planning another trip is not offered', () => {
    expect(placeCardActions({ ...base, scoped: true })).toEqual({ primary: 'add', wide: [], row: ['directions'] });
    expect(placeCardActions({ ...base, scoped: true, hasBooking: true })).toEqual({ primary: 'add', wide: ['book'], row: ['directions'] });
  });
  it('leaves out directions without a position', () => {
    expect(placeCardActions({ ...base, hasPosition: false }).row).toEqual(['add']);
  });
});
