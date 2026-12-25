import { dealtHandsKey } from '../../../shared/navigation/learnerBrowserData';

function dealtHands(username: string) {
  return localStorage.getItem(dealtHandsKey(username))?.split(' ') ?? [];
}

/** Whether this browser already dealt the exam's cards, so they move only the first time the learner sees them. */
export function handWasDealt(username: string, examId: string): boolean {
  try {
    return dealtHands(username).includes(examId);
  } catch {
    return false;
  }
}

export function rememberDealtHand(username: string, examId: string): void {
  if (handWasDealt(username, examId)) return;
  try {
    localStorage.setItem(dealtHandsKey(username), [...dealtHands(username), examId].join(' '));
  } catch {
    // With storage blocked, the cards are dealt each time the hand shows.
  }
}
