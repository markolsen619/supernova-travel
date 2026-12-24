/**
 * What to tell someone when an action they tapped fails (owner's polish pass, 2026-12-24). A mutation opts in with
 * `meta: { failure: "Couldn't delete this booking" }`; one without it has a form or list that shows its own error.
 */
export const FAILURE_HELP = 'Check your connection and try again.';

/**
 * A caught error as something a person can act on. Our own `throw new Error("…")` messages are written for people;
 * Firebase errors carry a `code` ("storage/unauthorized…") and network ones are TypeErrors, so those get the fallback.
 */
export function errorForPeople(e: unknown, fallback: string = FAILURE_HELP): string {
  // Our Cloud Functions send sentences; a crash or timeout sends a bare word ("INTERNAL", "deadline-exceeded").
  const code = (e as { code?: unknown } | null)?.code;
  if (e instanceof Error && typeof code === 'string' && code.startsWith('functions/')) return e.message.trim().includes(' ') ? e.message : fallback;
  if (!(e instanceof Error) || e.name !== 'Error' || 'code' in e || !e.message || e.message === 'Not authenticated') return fallback;
  return e.message;
}

export function mutationFailure(meta: Record<string, unknown> | undefined): string | null {
  return typeof meta?.failure === 'string' && meta.failure ? meta.failure : null;
}
