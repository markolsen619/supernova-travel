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
