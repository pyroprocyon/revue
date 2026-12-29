export const SIGNED_IN_HINT_KEY = 'revue.signed-in-hint';
export const SESSION_REVISION_KEY = 'revue.session-revision';
export const LAST_LEARNER_KEY = 'revue.last-learner';
export const LAST_TODAY_KEY = 'revue.last-today';

/**
 * Remembers in this browser whether the last confirmed session was signed in. The hint can choose
 * a loading state or start a code download. It grants no access.
 */
export function saveSignedInHint(signedIn: boolean) {
  try {
    if (signedIn) {
      localStorage.setItem(SIGNED_IN_HINT_KEY, 'true');
    } else {
      localStorage.removeItem(SIGNED_IN_HINT_KEY);
      localStorage.removeItem(LAST_LEARNER_KEY);
      localStorage.removeItem(LAST_TODAY_KEY);
    }
  } catch {
    // Storage is optional; the server still determines the session.
  }
}

/** Lets the next page load start the learner's own paused review read before the account check answers. */
export function rememberLastLearner(username: string) {
  try {
    if (localStorage.getItem(LAST_LEARNER_KEY) !== username) localStorage.removeItem(LAST_TODAY_KEY);
    localStorage.setItem(LAST_LEARNER_KEY, username);
  } catch {
    // Storage is optional; the early read then leaves the paused review out.
  }
}

export function lastLearner() {
  try {
    return localStorage.getItem(LAST_LEARNER_KEY);
  } catch {
    return null;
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
