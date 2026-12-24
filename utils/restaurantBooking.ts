/**
 * Reserving a table (spec 2026-12-23): OpenTable's search in the US and Canada. The link carries only the restaurant's
 * name and city. Elsewhere there's no partner, and the button stays on Google Maps. Pure.
 */
import { applyTemplate } from '@/utils/partnerLinks';

const OPENTABLE_COUNTRIES = new Set(['US', 'CA']);

export const reservePartner = (countryCode: string | null | undefined): 'opentable' | null =>
  countryCode && OPENTABLE_COUNTRIES.has(countryCode.toUpperCase()) ? 'opentable' : null;

/** Google place types people walk into. */
const WALK_IN = new Set(['cafe', 'coffee_shop', 'bakery', 'fast_food_restaurant', 'ice_cream_shop', 'sandwich_shop', 'bar', 'pub']);

/** A type we don't know yet counts as a restaurant. */
export const takesReservations = (primaryType: string | null | undefined) => !primaryType || !WALK_IN.has(primaryType);

/** opentable.com covers Canada too (opentable.ca stayed blank, 2026-12-23). */
export const openTableUrl = (searchText: string, template: string | null) =>
  applyTemplate(`https://www.opentable.com/s?${new URLSearchParams({ term: searchText }).toString()}`, template);
