/** What sign-up says when Firebase refuses (first five minutes, 2026-12-22): name the problem, never just "failed". */
export function signUpErrorMessage(code: string | undefined): string {
  switch (code) {
    case 'auth/email-already-in-use': return 'An account with this email already exists.';
    case 'auth/invalid-email': return 'That email address doesn’t look right.';
    case 'auth/weak-password': return 'Choose a stronger password: at least 8 characters.';
    case 'auth/network-request-failed': return 'You’re offline. Check your connection and try again.';
    case 'auth/too-many-requests': return 'Too many attempts. Wait a minute and try again.';
    default: return 'Sign up failed. Try again in a moment.';
  }
}
