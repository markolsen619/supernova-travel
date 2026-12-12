/**
 * Explore's Find friends field (owner, 2026-12-11): what it shows for what's typed. People only — the globe's search
 * still covers places and trips. Pure.
 */
export type FriendSearchState = 'idle' | 'typing' | 'loading' | 'results' | 'empty';

/** Shared when nobody matches: the bio link page has both store badges. */
export const INVITE_MESSAGE = "I'm planning trips on Supernova — join me: https://supernovatravel.xyz";

export function friendSearch<T extends { uid: string }>(query: string, isSearching: boolean, users: T[], selfUid: string | null): { state: FriendSearchState; people: T[] } {
  const q = query.trim();
  if (!q) return { state: 'idle', people: [] };
  if (q.length < 2) return { state: 'typing', people: [] };
  if (isSearching) return { state: 'loading', people: [] };
  const people = users.filter((u) => u.uid !== selfUid);
  return people.length ? { state: 'results', people } : { state: 'empty', people: [] };
}
