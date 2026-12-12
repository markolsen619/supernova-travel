import { friendSearch, INVITE_MESSAGE } from '@/utils/findFriends';

const u = (uid: string) => ({ uid, fullName: uid, username: uid });

describe('friendSearch (Explore → Find friends, owner 2026-12-11)', () => {
  it('empty field: Explore shows as usual', () => {
    expect(friendSearch('', false, [], 'me')).toEqual({ state: 'idle', people: [] });
    expect(friendSearch('   ', false, [], 'me').state).toBe('idle');
  });
  it('one letter: keep typing (search starts at two)', () => {
    expect(friendSearch('s', false, [], 'me').state).toBe('typing');
  });
  it('searching, then results without yourself', () => {
    expect(friendSearch('st', true, [], 'me').state).toBe('loading');
    expect(friendSearch('steve', false, [u('me'), u('steve')], 'me')).toEqual({ state: 'results', people: [u('steve')] });
  });
  it('nothing found (or only yourself): invite', () => {
    expect(friendSearch('zzz', false, [], 'me').state).toBe('empty');
    expect(friendSearch('me', false, [u('me')], 'me').state).toBe('empty');
  });
  it('the invite links to the store page', () => {
    expect(INVITE_MESSAGE).toContain('https://supernovatravel.xyz');
  });
});
