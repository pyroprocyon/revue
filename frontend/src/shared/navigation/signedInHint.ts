export const SIGNED_IN_HINT_KEY = 'revue.signed-in-hint';
export const SESSION_REVISION_KEY = 'revue.session-revision';
export const SIGNED_IN_AT_KEY = 'revue.signed-in-at';
export const LAST_LEARNER_KEY = 'revue.last-learner';
export const LAST_TODAY_KEY = 'revue.last-today';

/** The server's `server.servlet.session.cookie.max-age`, counted from sign-in even for someone who studies daily. */
export const SIGN_IN_LASTS_MS = 30 * 86_400_000;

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
      localStorage.removeItem(SIGNED_IN_AT_KEY);
      localStorage.removeItem(LAST_LEARNER_KEY);
      localStorage.removeItem(LAST_TODAY_KEY);
    }
  } catch {
    // Storage is optional; the server still determines the session.
  }
}

export function noteSignIn(username: string) {
  saveSignedInHint(true);
  rememberLastLearner(username);
  try {
    localStorage.setItem(SIGNED_IN_AT_KEY, String(Date.now()));
  } catch {
    // Storage is optional; the page then learns that the sign-in ended from the server.
  }
}

/**
 * Run before the first render, so a page doesn't open as the last learner's after the browser dropped their cookie. A
 * password change starts a newer cookie without a new time here, and the server's answer then restores the hint.
 */
export function forgetEndedSignIn() {
  try {
    const signedInAt = localStorage.getItem(SIGNED_IN_AT_KEY);
    if (signedInAt !== null && Date.now() - Number(signedInAt) >= SIGN_IN_LASTS_MS) saveSignedInHint(false);
  } catch {
    // With storage blocked, no sign-in was remembered.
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

/** Lets a page start as the learner's own. A browser that blocks storage can't tell, so it starts as a guest's. */
export function remembersSignIn() {
  try {
    return localStorage.getItem(SIGNED_IN_HINT_KEY) === 'true';
  } catch {
    return false;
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
