export const DECK_UNDO_KEY = 'revue.deck-undo-window';

export function pausedReviewKey(username: string) {
  return `revue.paused-review.${username}`;
}

export function examCardShownKey(username: string) {
  return `revue.exam-card-shown.${username}`;
}

export function dealtHandsKey(username: string) {
  return `revue.dealt-hands.${username}`;
}

export function shownDayCardKey(username: string) {
  return `revue.shown-day-card.${username}`;
}

export function shownMilestonesKey(username: string) {
  return `revue.shown-milestones.${username}`;
}

export function shownSunriseKey(username: string) {
  return `revue.shown-sunrise.${username}`;
}

export function cardHoldLearnedKey(username: string) {
  return `revue.card-hold-learned.${username}`;
}

export function shownFireworksKey(username: string) {
  return `revue.shown-fireworks.${username}`;
}

export function pasteDraftKey(username: string) {
  return `revue.paste-draft.${username}`;
}

/** Removes the text a learner pasted. It is their own notes, so it must not outlive a sign-out. */
export function forgetPasteDraft(username: string) {
  try {
    sessionStorage.removeItem(pasteDraftKey(username));
  } catch {
    // With storage blocked, nothing was saved either.
  }
}

/** Removes what this browser remembers about one learner's study, for a learner who asked to delete their account. */
export function forgetLearnerBrowserData(username: string) {
  try {
    localStorage.removeItem(pausedReviewKey(username));
    localStorage.removeItem(examCardShownKey(username));
    localStorage.removeItem(dealtHandsKey(username));
    localStorage.removeItem(shownDayCardKey(username));
    localStorage.removeItem(shownMilestonesKey(username));
    localStorage.removeItem(shownSunriseKey(username));
    localStorage.removeItem(cardHoldLearnedKey(username));
    localStorage.removeItem(shownFireworksKey(username));
    sessionStorage.removeItem(DECK_UNDO_KEY);
    sessionStorage.removeItem(pasteDraftKey(username));
  } catch {
    // With storage blocked, nothing was saved either.
  }
}
