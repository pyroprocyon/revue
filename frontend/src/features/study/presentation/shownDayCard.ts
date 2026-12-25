import { shownDayCardKey } from '../../../shared/navigation/learnerBrowserData';

/** Whether this browser already turned the day's card over, so it leads only the first finish of the day. */
export function dayCardWasShown(username: string, day: number): boolean {
  try {
    return localStorage.getItem(shownDayCardKey(username)) === String(day);
  } catch {
    return false;
  }
}

export function rememberShownDayCard(username: string, day: number): void {
  try {
    localStorage.setItem(shownDayCardKey(username), String(day));
  } catch {
    // With storage blocked, the card turns over at every finish.
  }
}
