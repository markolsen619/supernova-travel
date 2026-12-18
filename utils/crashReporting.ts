/** Sentry's options and the coded user id (spec 2026-12-17). Pure: the native SDK is wired in services/crashReporting. */
const REPORTING_CHANNELS = new Set(['production', 'preview']);

export function sentryOptions(env: { dsn?: string | null; channel?: string | null; version?: string | null; build?: string | null }) {
  const enabled = !!env.dsn && !!env.channel && REPORTING_CHANNELS.has(env.channel);
  return {
    enabled,
    ...(env.dsn ? { dsn: env.dsn } : {}),
    environment: env.channel ?? 'development',
    ...(env.version ? { release: `com.supernovatravel.app@${env.version}+${env.build ?? '0'}` } : {}),
    ...(env.build ? { dist: env.build } : {}),
    sendDefaultPii: false as const,
    tracesSampleRate: 0 as const,
    profilesSampleRate: 0 as const,
    enableAutoSessionTracking: true as const,
    attachScreenshot: false as const,
    attachViewHierarchy: false as const,
    // Native network breadcrumbs bypass beforeSend on native crashes and carry URLs (final review I1).
    enableNetworkBreadcrumbs: false as const,
  };
}

export async function crashUserId(uid: string, sha256Hex: (s: string) => Promise<string>): Promise<string> {
  return (await sha256Hex(`supernova:${uid}`)).slice(0, 16);
}
