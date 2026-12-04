export const SIGNED_IN_HINT_KEY = 'revue.signed-in-hint';
export const SESSION_REVISION_KEY = 'revue.session-revision';

/**
 * Remembers in this browser whether the last confirmed session was signed in. The hint can choose
 * a loading state or start a code download. It grants no access.
 */
export function saveSignedInHint(signedIn: boolean) {
  try {
    if (signedIn) localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    else localStorage.removeItem(SIGNED_IN_HINT_KEY);
  } catch {
    // Storage is optional; the server still determines the session.
  }
}

/** Wait when the browser remembers a sign-in or cannot read its hint. */
export function shouldWaitForSession() {
  try {
    return localStorage.getItem(SIGNED_IN_HINT_KEY) === 'true';
  } catch {
    return true;
  }
}
