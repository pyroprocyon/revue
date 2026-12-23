import { countText } from '../../../shared/ui/cardCount';
import type { Aces, Joker, LongestMemory } from '../application/aces';
import { dateFormat } from './dateFormat';

export function aceNoun(aces: number) {
  return aces === 1 ? 'Ace' : 'Aces';
}

/** "500 Aces" */
export function aceCountText(aces: number) {
  return `${countText(aces)} ${aceNoun(aces)}`;
}

/** "Oct 14" */
const dayText = dateFormat({ month: 'short', day: 'numeric' });

/** "Oct 14, 2025" */
const dayWithYearText = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' });

export function reachedOnText(date: string, { today }: Pick<Aces, 'today'>) {
  if (date === today) return 'Today';
  return date.slice(0, 4) === today.slice(0, 4) ? dayText(date) : dayWithYearText(date);
}

const NO_BREAK_SPACE = '\u00a0';

function timesText(times: number) {
  if (times === 1) return 'once';
  return times === 2 ? 'twice' : `${countText(times)}${NO_BREAK_SPACE}times`;
}

function daysText(days: number) {
  return `${countText(days)}${NO_BREAK_SPACE}${days === 1 ? 'day' : 'days'}`;
}

const DAY_MS = 86_400_000;

function caughtOnText(date: string, aces: Pick<Aces, 'today'>) {
  if (date === aces.today) return 'Today';
  if (Date.parse(aces.today) - Date.parse(date) === DAY_MS) return 'Yesterday';
  return `On ${reachedOnText(date, aces).replace(' ', NO_BREAK_SPACE)}`;
}

/** "It fooled you 3 times. On Dec 9, after 41 days, it couldn’t." */
export function jokerStoryText({ timesMissed, caughtOn, daysBetweenReviews }: Joker, aces: Pick<Aces, 'today'>) {
  return `It fooled you ${timesText(timesMissed)}. ${caughtOnText(caughtOn, aces)}, after ${daysText(daysBetweenReviews)}, it couldn’t.`;
}

/** "Still by heart after 64 days, your longest gap." */
export function longestMemoryText({ days }: LongestMemory) {
  return `Still by heart after ${daysText(days)}, your longest gap.`;
}
