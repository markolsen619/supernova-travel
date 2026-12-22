import { readdirSync, readFileSync } from 'fs';
import { join } from 'path';

// Android 1.2.3 crash (Sentry, 2026-12-22): signed out, the app shows Home (pull-to-refresh = SwipeRefreshLayout) and
// replaces it with welcome; react-native-screens 4.16 inserted a filler view *before* the refresh spinner during the
// transition, leaving its cached drawing index stale → "getChildDrawingOrder() returned invalid index 2 (child count is 2)".
// Fixed upstream in react-native-screens 4.28.0 (PR #4519); patched here until Expo's pinned version includes it.
describe('react-native-screens patch', () => {
  it('appends the SwipeRefreshLayout transition filler instead of inserting it before the spinner', () => {
    const dir = join(__dirname, '../../patches');
    const file = readdirSync(dir).find((f) => f.startsWith('react-native-screens+'));
    expect(file).toBeDefined();
    const patch = readFileSync(join(dir, file!), 'utf8');
    expect(patch).toMatch(/^-\s+it\.addView\(View\(context\), i\)$/m);
    expect(patch).toMatch(/^\+\s+it\.addView\(View\(context\)\)$/m);
  });
});
