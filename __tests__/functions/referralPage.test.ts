import { referralPageHtml } from '../../functions/src/referralPage';

describe('referralPageHtml', () => {
  it('names the inviter by first name and offers the month', () => {
    const html = referralPageHtml({ inviterFirstName: 'Mark', code: 'abcdefgh' });
    expect(html).toContain('Mark invited you to Supernova');
    expect(html).toContain('a month of Pro free');
    expect(html).toContain('referrer=ref%3Dabcdefgh');
    expect(html).toContain('data-copy="https://supernovatravel.xyz/r/abcdefgh"');
  });
  it('escapes names and falls back for unknown codes', () => {
    expect(referralPageHtml({ inviterFirstName: '<b>x</b>', code: 'abcdefgh' })).not.toContain('<b>x</b>');
    const generic = referralPageHtml({ inviterFirstName: null, code: null });
    expect(generic).toContain('Join Supernova');
    expect(generic).not.toContain('referrer=ref');
  });
});

describe('final review I6: a way back in after a lost clipboard read', () => {
  it('offers Open in Supernova with the app link', () => {
    const html = referralPageHtml({ inviterFirstName: 'Mark', code: 'abcdefgh' });
    expect(html).toContain('href="supernova://r/abcdefgh"');
    expect(html).toContain('Open in Supernova');
  });
});

describe('official store badges (polish 2026-12-23)', () => {
  const named = referralPageHtml({ inviterFirstName: 'Mark', code: 'abcdefgh' });
  const generic = referralPageHtml({ inviterFirstName: null, code: null });
  it.each([['named', named], ['generic', generic]])('%s page: Apple’s and Google’s own badges, labelled', (_name, html) => {
    expect(html).toMatch(/<a [^>]*aria-label="Download on the App Store"[^>]*><img class="badge-apple" src="\/links\/app-store-badge\.svg"/);
    expect(html).toMatch(/<a [^>]*aria-label="Get it on Google Play"[^>]*><img class="badge-play" src="\/links\/google-play-badge\.png"/);
    expect(html).toContain('.badge-apple {');
    expect(html).not.toContain('class="store"');
  });
  it('the badges still carry the invite: copied for the App Store, in the link for Play', () => {
    expect(named).toMatch(/<a [^>]*data-copy="https:\/\/supernovatravel\.xyz\/r\/abcdefgh"[^>]*><img class="badge-apple"/);
    expect(named).toMatch(/<a [^>]*referrer=ref%3Dabcdefgh"[^>]*><img class="badge-play"/);
  });
});
