/**
 * True when a query has nothing to show because it couldn't load. Offline, TanStack Query pauses instead of failing:
 * `isLoading` and `isError` are both false, so a screen checking only those claims the list is empty.
 */
export function loadFailed(q: { data: unknown; isError: boolean; fetchStatus: 'fetching' | 'paused' | 'idle' }): boolean {
  return q.data === undefined && (q.isError || q.fetchStatus === 'paused');
}
