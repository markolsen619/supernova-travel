import { createHash } from 'crypto';
import { sentryOptions, crashUserId } from '@/utils/crashReporting';

describe('sentryOptions', () => {
  it('disabled in development or without a DSN', () => {
    expect(sentryOptions({ dsn: null, channel: 'production', version: '1.2.3', build: '83' }).enabled).toBe(false);
    expect(sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: 'development', version: '1.2.3', build: '83' }).enabled).toBe(false);
    expect(sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: null, version: '1.2.3', build: '83' }).enabled).toBe(false);
  });
  it('production and preview report, tagged by release and build, with nothing personal and no tracing', () => {
    const o = sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: 'production', version: '1.2.3', build: '83' });
    expect(o).toMatchObject({
      enabled: true, environment: 'production', release: 'com.supernovatravel.app@1.2.3+83', dist: '83',
      sendDefaultPii: false, tracesSampleRate: 0, profilesSampleRate: 0, enableAutoSessionTracking: true,
      attachScreenshot: false, attachViewHierarchy: false,
    });
    expect(sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: 'preview', version: '1.2.3', build: '83' }).enabled).toBe(true);
  });
});

describe('crashUserId', () => {
  const sha = async (s: string) => createHash('sha256').update(s).digest('hex');
  it('is a stable 16-hex code, never the uid itself', async () => {
    const a = await crashUserId('Dsmjg2lLzcVJfyRvPkv6bQyjRgS2', sha);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(a).toBe(await crashUserId('Dsmjg2lLzcVJfyRvPkv6bQyjRgS2', sha));
    expect(a).not.toContain('Dsmjg');
    expect(a).toBe((await sha('supernova:Dsmjg2lLzcVJfyRvPkv6bQyjRgS2')).slice(0, 16));
  });
});

describe('final review I1: no native network breadcrumbs', () => {
  it('turns off network breadcrumbs, which bypass the JS scrubber on native crashes', () => {
    expect(sentryOptions({ dsn: 'https://k@o.ingest.sentry.io/1', channel: 'production', version: '1', build: '1' }).enableNetworkBreadcrumbs).toBe(false);
  });
});
