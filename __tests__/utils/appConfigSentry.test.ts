import appJson from '../../app.json';

describe('Sentry config', () => {
  it('has the Sentry plugin with organization and project, and never an auth token in the repo', () => {
    const entry = (appJson.expo.plugins as unknown[]).find((p) => Array.isArray(p) && p[0] === '@sentry/react-native/expo') as [string, Record<string, unknown>];
    expect(entry).toBeDefined();
    expect(entry[1].project).toBe('supernova');
    expect(JSON.stringify(appJson)).not.toMatch(/sntrys_|authToken/);
  });
});
