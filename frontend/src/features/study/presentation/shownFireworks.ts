import { shownFireworksKey } from '../../../shared/navigation/learnerBrowserData';

export function fireworksWereShown(username: string, day: number): boolean {
  try {
    return localStorage.getItem(shownFireworksKey(username)) === String(day);
  } catch {
    return true;
  }
}

export function rememberFireworks(username: string, day: number): void {
  try {
    localStorage.setItem(shownFireworksKey(username), String(day));
  } catch {
    // With storage blocked, the fireworks never move.
  }
}
