import { examCardShownKey } from '../../../shared/navigation/learnerBrowserData';

/** Whether an exam card stood beside the review card last time, so Today can keep its place before the exams load. */
export function examCardWasShown(username: string): boolean {
  try {
    return localStorage.getItem(examCardShownKey(username)) !== null;
  } catch {
    return false;
  }
}

export function rememberExamCard(username: string, shown: boolean): void {
  try {
    if (shown) localStorage.setItem(examCardShownKey(username), '1');
    else localStorage.removeItem(examCardShownKey(username));
  } catch {
    // With storage blocked, the review card starts at full width.
  }
}
