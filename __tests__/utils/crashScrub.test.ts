import { scrubText, scrubEvent, scrubBreadcrumb } from '@/utils/crashScrub';

describe('scrubText', () => {
  it('scrubs every secret-bearing pattern', () => {
    expect(scrubText('mail olsen.mark85@gmail.com now')).toBe('mail [email] now');
    expect(scrubText('https://supernova-a2125.web.app/join/abcd1234efgh5678?x=1')).toBe('https://supernova-a2125.web.app/join/[token]');
    expect(scrubText('GET https://supernova-a2125.web.app/cal/abcdefabcdefabcdefabcdef')).toBe('GET https://supernova-a2125.web.app/cal/[token]');
    expect(scrubText('https://supernova-a2125.web.app/wallet/apple/eyJhbGciOi.pkpass')).toBe('https://supernova-a2125.web.app/wallet/apple/[token]');
    expect(scrubText('forward to k3j9x0a1b2@supernovatravel.xyz')).toBe('forward to [import-address]');
    expect(scrubText('https://maps.example.com/p?key=AIzaSECRET&q=x')).toBe('https://maps.example.com/p');
  });
  it('caps long strings at 500 characters', () => {
    expect(scrubText('x'.repeat(900))).toHaveLength(500);
  });
});

describe('scrubEvent', () => {
  it('scrubs messages, exception values, request URLs, tags and extra', () => {
    const e = scrubEvent({
      message: 'failed for a@b.co',
      exception: { values: [{ value: 'open /join/zzz111yyy222xxx3 failed' }] },
      request: { url: 'https://x.y/z?token=1' },
      tags: { note: 'c@d.ee' },
      extra: { url: 'https://supernova-a2125.web.app/cal/aaaaaaaaaaaaaaaaaaaaaaaa' },
      user: { id: 'abc', email: 'leak@x.com', ip_address: '1.2.3.4' },
    });
    expect(e.message).toBe('failed for [email]');
    expect(e.exception.values[0].value).toBe('open /join/[token] failed');
    expect(e.request.url).toBe('https://x.y/z');
    expect(e.tags.note).toBe('[email]');
    expect(e.extra.url).toBe('https://supernova-a2125.web.app/cal/[token]');
    expect(e.user).toEqual({ id: 'abc' });
  });
});

describe('scrubBreadcrumb', () => {
  it('drops console and typed-text breadcrumbs, keeps route patterns without values', () => {
    expect(scrubBreadcrumb({ category: 'console', message: 'hi' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'ui.input', message: 'typed' })).toBeNull();
    expect(scrubBreadcrumb({ category: 'navigation', data: { from: '/trip/abc', to: '/trip/[id]', params: { id: 'abc' } } }))
      .toEqual({ category: 'navigation', data: { from: '/trip/abc', to: '/trip/[id]' } });
    expect(scrubBreadcrumb({ category: 'http', data: { url: 'https://a.b/c?d=e' } })).toEqual({ category: 'http', data: { url: 'https://a.b/c' } });
  });
});

describe('final review I1: breadcrumbs merged into events, native network crumbs, storage paths', () => {
  it('scrubs the breadcrumbs carried on an event, dropping console ones', () => {
    const e = scrubEvent({ breadcrumbs: [
      { category: 'console', message: 'x' },
      { category: 'http', data: { url: 'https://supernova-a2125.web.app/wallet/apple/abc123.pkpass', 'http.query': 'alt=media&token=SECRET', 'http.fragment': 'f' } },
    ] });
    expect(e.breadcrumbs).toEqual([{ category: 'http', data: { url: 'https://supernova-a2125.web.app/wallet/apple/[token]' } }]);
  });
  it('masks Firebase Storage object paths (they carry the raw uid)', () => {
    expect(scrubText('https://firebasestorage.googleapis.com/v0/b/x.appspot.com/o/journal_photos%2FDsmjg2l%2Ftrip%2Fa.jpg?alt=media&token=t'))
      .toBe('https://firebasestorage.googleapis.com/v0/b/x.appspot.com/o/[path]');
  });
  it('drops bare query strings carrying tokens', () => {
    expect(scrubText('alt=media&token=abc')).toBe('[query]');
  });
});
