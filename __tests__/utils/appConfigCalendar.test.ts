import appJson from '../../app.json';

// expo-calendar's iOS module checks the Reminders permission when it starts and stops the app (EXFatal) when
// NSRemindersFullAccessUsageDescription is missing — build 81 crashed at launch (2026-12-15). The text must stay.
describe('expo-calendar config', () => {
  it('keeps a reminders purpose string so the calendar module never stops the app', () => {
    const entry = (appJson.expo.plugins as unknown[]).find((p) => Array.isArray(p) && p[0] === 'expo-calendar') as [string, Record<string, unknown>];
    expect(entry).toBeDefined();
    expect(typeof entry[1].remindersPermission).toBe('string');
    expect(String(entry[1].remindersPermission).length).toBeGreaterThan(10);
  });
});

describe('expo-calendar on Android', () => {
  it('does not block WRITE_CALENDAR — the module asks for and requires read and write together, so blocking it means calendar access is never granted', () => {
    expect(appJson.expo.android.blockedPermissions).not.toContain('android.permission.WRITE_CALENDAR');
  });
});
