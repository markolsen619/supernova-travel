/** Private accounts — the app's rules, pure and tested. Server side: functions/src/privacy.ts. */
export function isPrivateAccount(user: { settings?: { privacy?: string } } | null | undefined): boolean {
  return user?.settings?.privacy === 'private';
}

/** A private account is locked to everyone but its owner and its followers. */
export function profileAccess(a: { viewerUid: string; ownerUid: string; isPrivate: boolean; viewerFollows: boolean }): 'full' | 'locked' {
  if (!a.isPrivate || a.viewerFollows || (a.viewerUid && a.viewerUid === a.ownerUid)) return 'full';
  return 'locked';
}

export type FollowButtonState = 'self' | 'following' | 'requested' | 'request' | 'follow';

export function followButtonState(a: { isSelf: boolean; isFollowing: boolean; hasRequested: boolean; targetPrivate: boolean }): FollowButtonState {
  if (a.isSelf) return 'self';
  if (a.isFollowing) return 'following';
  if (a.targetPrivate) return a.hasRequested ? 'requested' : 'request';
  return 'follow';
}

/** While private, trips can't be made Public (the rules refuse it too). */
export function publicAllowed(isPrivate: boolean): boolean {
  return !isPrivate;
}

/**
 * A new post's visibility. While private it's followers-only, marked so going
 * public later restores it like the posts it had already (functions/src/privacy.ts).
 */
export function newPostVisibility(isPrivate: boolean): { visibility: 'public' } | { visibility: 'followers'; publicWhenAccountPublic: true } {
  return isPrivate ? { visibility: 'followers', publicWhenAccountPublic: true } : { visibility: 'public' };
}

/** Whether a post of this visibility is yours to see. Unset = from before posts had one = public. */
export function canSeePost(visibility: string | undefined, a: { isAuthor: boolean; follows: boolean }): boolean {
  if (visibility === undefined || visibility === 'public') return true;
  return visibility === 'followers' && (a.isAuthor || a.follows);
}

/**
 * What someone else's profile says when it has no trips to show them (owner, 2026-12-10: a friend saw only empty space
 * and couldn't tell why). Not following: invite to follow (or request, on a private account) — followers-only trips
 * appear once they do. Following: nothing has been shared yet.
 */
export function profileTripsEmpty(a: { followState: Exclude<FollowButtonState, 'self'>; firstName: string | null }): { title: string; description: string; action: 'follow' | 'request' | null } {
  const who = a.firstName?.trim() || null;
  switch (a.followState) {
    case 'following':
      return { title: 'No trips yet', description: `Trips ${who ?? 'they'} share${who ? 's' : ''} will show up here.`, action: null };
    case 'requested':
      return { title: 'Request sent', description: `${who ?? 'They'}'ll see your request. Their trips show up here once they accept.`, action: null };
    case 'request':
      return { title: `Follow ${who ? `${who} ` : ''}to see their trips`, description: 'This account is private. Send a request to follow.', action: 'request' };
    case 'follow':
      return { title: `Follow ${who ? `${who} ` : ''}to see their trips`, description: 'Trips shared with followers show up here once you follow.', action: 'follow' };
  }
}
