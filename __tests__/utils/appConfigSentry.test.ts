import appJson from '../../app.json';

describe('Sentry config', () => {
  it('has the Sentry plugin with organization and project, and never an auth token in the repo', () => {
    const entry = (appJson.expo.plugins as unknown[]).find((p) => Array.isArray(p) && p[0] === '@sentry/react-native/expo') as [string, Record<string, unknown>];
    expect(entry).toBeDefined();
    expect(entry[1].project).toBe('supernova');
    expect(JSON.stringify(appJson)).not.toMatch(/sntrys_|authToken/);
  });
});

import easJson from '../../eas.json';

describe('final review I2: a Sentry upload problem never fails a build', () => {
  it('store builds allow upload failure; development builds skip the upload', () => {
    const b = (easJson as { build: Record<string, { env?: Record<string, string> }> }).build;
    expect(b.production.env?.SENTRY_ALLOW_FAILURE).toBe('true');
    expect(b.preview.env?.SENTRY_ALLOW_FAILURE).toBe('true');
    expect(b.development.env?.SENTRY_DISABLE_AUTO_UPLOAD).toBe('true');
  });
});
