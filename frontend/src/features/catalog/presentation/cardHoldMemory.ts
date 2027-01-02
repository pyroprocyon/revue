import { cardHoldLearnedKey } from '../../../shared/navigation/learnerBrowserData';

export function hasHeldACard(username: string): boolean {
  try {
    return localStorage.getItem(cardHoldLearnedKey(username)) !== null;
  } catch {
    return false;
  }
}

export function rememberCardHold(username: string): void {
  try {
    localStorage.setItem(cardHoldLearnedKey(username), '1');
  } catch {
    // With storage blocked, the tip returns on the next visit.
  }
}
