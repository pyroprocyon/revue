import { shownSunriseKey } from '../../../shared/navigation/learnerBrowserData';

export function sunriseWasShown(username: string, day: number, studiedToday: boolean): boolean {
  try {
    const shown = localStorage.getItem(shownSunriseKey(username));
    return shown === momentOf(day, studiedToday) || shown === momentOf(day, true);
  } catch {
    return true;
  }
}

export function rememberSunrise(username: string, day: number, studiedToday: boolean): void {
  try {
    localStorage.setItem(shownSunriseKey(username), momentOf(day, studiedToday));
  } catch {
    // With storage blocked, the sun never moves.
  }
}

const momentOf = (day: number, studiedToday: boolean) => `${day} ${studiedToday ? 'studied' : 'open'}`;
