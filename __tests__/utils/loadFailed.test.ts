import { loadFailed } from '@/utils/loadFailed';

describe('loadFailed', () => {
  it('is true for an error, or a load paused offline, with nothing saved', () => {
    expect(loadFailed({ data: undefined, isError: true, fetchStatus: 'idle' })).toBe(true);
    expect(loadFailed({ data: undefined, isError: false, fetchStatus: 'paused' })).toBe(true);
  });
  it('is false while loading, before a query is enabled, and whenever there is something to show', () => {
    expect(loadFailed({ data: undefined, isError: false, fetchStatus: 'fetching' })).toBe(false);
    expect(loadFailed({ data: undefined, isError: false, fetchStatus: 'idle' })).toBe(false);
    expect(loadFailed({ data: [], isError: false, fetchStatus: 'paused' })).toBe(false);
    expect(loadFailed({ data: [], isError: true, fetchStatus: 'idle' })).toBe(false);
    expect(loadFailed({ data: null, isError: false, fetchStatus: 'idle' })).toBe(false);
  });
});
