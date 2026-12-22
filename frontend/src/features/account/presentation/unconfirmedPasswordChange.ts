const UNCONFIRMED_PASSWORD_CHANGE_KEY = 'revue.unconfirmed-password-change';

/** Lets sign-in say which password to try, when a change got no answer and its session then ended. Kept for this tab. */
export function noteUnconfirmedPasswordChange(unconfirmed: boolean) {
  try {
    if (unconfirmed) sessionStorage.setItem(UNCONFIRMED_PASSWORD_CHANGE_KEY, 'true');
    else sessionStorage.removeItem(UNCONFIRMED_PASSWORD_CHANGE_KEY);
  } catch {
    // Storage is optional; sign-in then opens without the advice.
  }
}

export function hasUnconfirmedPasswordChange() {
  try {
    return sessionStorage.getItem(UNCONFIRMED_PASSWORD_CHANGE_KEY) !== null;
  } catch {
    return false;
  }
}
