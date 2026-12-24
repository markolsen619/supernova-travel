/**
 * Which buttons the place card shows, and which one leads (owner, 2026-12-24). At most one is filled; the others share
 * one quieter look, `wide` ones on their own line and `row` ones side by side. Pure.
 */
export type PlaceCardAction = 'book' | 'plan' | 'add' | 'directions';

export interface PlaceCardActions { primary: PlaceCardAction | null; wide: PlaceCardAction[]; row: PlaceCardAction[] }

export function placeCardActions(o: {
  /** Opened from an itinerary stop: 'add' is then "Show on map". */
  fromTrip: boolean;
  /** Opened inside one trip, so planning another trip here makes no sense. */
  scoped: boolean;
  hasBooking: boolean;
  hasPosition: boolean;
}): PlaceCardActions {
  const primary: PlaceCardAction | null = o.scoped && !o.fromTrip ? 'add' : o.hasBooking ? 'book' : o.fromTrip ? null : 'plan';
  const wide: PlaceCardAction[] = [];
  if (o.hasBooking && primary !== 'book') wide.push('book');
  if (!o.scoped && !o.fromTrip && primary !== 'plan') wide.push('plan');
  const row: PlaceCardAction[] = [];
  if (o.hasPosition) row.push('directions');
  if (primary !== 'add') row.push('add');
  return { primary, wide, row };
}
