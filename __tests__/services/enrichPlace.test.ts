jest.mock('@/services/firebase', () => ({ auth: {}, db: {}, storage: {}, functions: {} }));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(),
  setItem: jest.fn(),
  removeItem: jest.fn(),
}));

import { enrichPlaceById } from '@/services/places/googlePlaces';

describe('enrichPlaceById', () => {
  const realFetch = global.fetch;
  afterEach(() => {
    global.fetch = realFetch;
    jest.restoreAllMocks();
  });

  // A stop placed by Mapbox has no Google id (activityToPlace gives it ''): there is nothing to look up.
  it('asks Google nothing for a place without a Google id', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    const fetchMock = jest.fn().mockResolvedValue({ ok: false, status: 404, text: async () => '<!DOCTYPE html>' });
    global.fetch = fetchMock as unknown as typeof fetch;

    await expect(enrichPlaceById('')).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
