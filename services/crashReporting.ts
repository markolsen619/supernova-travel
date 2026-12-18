import * as Sentry from '@sentry/react-native';
import * as Crypto from 'expo-crypto';
import * as Updates from 'expo-updates';
import * as Application from 'expo-application';
import Constants from 'expo-constants';
import { crashUserId, sentryOptions } from '@/utils/crashReporting';
import { scrubBreadcrumb, scrubEvent } from '@/utils/crashScrub';

/**
 * Crash reporting (spec 2026-12-17): Sentry for native + JS crashes in preview/production builds only, scrubbed on
 * the phone (utils/crashScrub), no personal data, no tracing, no replay. initCrashReporting runs first in the root layout.
 */
export const navigationIntegration = Sentry.reactNavigationIntegration({ enableTimeToInitialDisplay: false });
let started = false;
let reporting = false;

/** Whether this build sends crash reports (false in development builds and without a DSN). */
export const crashReportingOn = () => reporting;

export function initCrashReporting(): void {
  if (started) return;
  started = true;
  const opts = sentryOptions({
    dsn: process.env.EXPO_PUBLIC_SENTRY_DSN ?? null,
    channel: Updates.channel ?? null,
    version: Application.nativeApplicationVersion ?? Constants.expoConfig?.version ?? null,
    build: Application.nativeBuildVersion ?? null,
  });
  if (!opts.enabled) return;
  reporting = true;
  Sentry.init({
    ...opts,
    integrations: [navigationIntegration],
    beforeSend: (event) => scrubEvent(event),
    beforeBreadcrumb: (b) => scrubBreadcrumb(b),
  });
}

export async function setCrashUser(uid: string | null): Promise<void> {
  try {
    if (!uid) { Sentry.setUser(null); return; }
    const id = await crashUserId(uid, (s) => Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, s));
    Sentry.setUser({ id });
  } catch {
    // Never let crash reporting break sign-in.
  }
}

export function sendTestCrash(kind: 'js' | 'native'): void {
  if (kind === 'native') Sentry.nativeCrash();
  else Sentry.captureException(new Error('Supernova test crash (Settings → About)'));
}

export const wrapRoot = Sentry.wrap;
