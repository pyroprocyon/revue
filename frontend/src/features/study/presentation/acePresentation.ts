import { cardNoun, countText } from '../../../shared/ui/cardCount';
import type { Aces, Joker, LongestMemory } from '../application/aces';
import { dateFormat } from './dateFormat';

export function aceNoun(aces: number) {
  return aces === 1 ? 'Ace' : 'Aces';
}

/** "500 Aces" */
export function aceCountText(aces: number) {
  return `${countText(aces)} ${aceNoun(aces)}`;
}

export function keeperNoun(keepers: number) {
  return keepers === 1 ? 'Keeper' : 'Keepers';
}

export function keeperCountText(keepers: number) {
  return `${countText(keepers)} ${keeperNoun(keepers)}`;
}

/** "Oct 14" */
const dayText = dateFormat({ month: 'short', day: 'numeric' });

/** "Oct 14, 2025" */
const dayWithYearText = dateFormat({ month: 'short', day: 'numeric', year: 'numeric' });

export function reachedOnText(date: string, { today }: Pick<Aces, 'today'>) {
  if (date === today) return 'Today';
  return date.slice(0, 4) === today.slice(0, 4) ? dayText(date) : dayWithYearText(date);
}

export const NO_BREAK_SPACE = '\u00a0';

export function cardsStartedText(cards: number) {
  return `${countText(cards)} ${cardNoun(cards)} started`;
}

export function daysStudiedText(days: number) {
  return `${countText(days)} ${days === 1 ? 'day' : 'days'} studied`;
}

const LONGEST_QUESTION = 140;
const EARLIEST_CUT = 100;
/** A full stop kept before the ellipsis would look like four dots. */
const UNFINISHED_END = /[\s.,:;!?([–—-]/;

export function shortQuestion(question: string) {
  const characters = Array.from(question);
  if (characters.length <= LONGEST_QUESTION) return question;
  const start = characters.slice(0, LONGEST_QUESTION);
  const lastSpace = start.findLastIndex((character) => /\s/.test(character));
  const wholeWords = lastSpace >= EARLIEST_CUT ? start.slice(0, lastSpace) : start;
  const lastKept = wholeWords.findLastIndex((character) => !UNFINISHED_END.test(character));
  const kept = lastKept >= 0 ? wholeWords.slice(0, lastKept + 1) : wholeWords;
  return `${kept.join('')}…`;
}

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
  return `On ${reachedOnText(date, aces)}`.replaceAll(/ (?!\d{4})/g, NO_BREAK_SPACE);
}

/** "It fooled you 3 times. On Dec 9, after 41 days, it couldn’t." */
export function jokerStoryText({ timesMissed, caughtOn, daysBetweenReviews }: Joker, aces: Pick<Aces, 'today'>) {
  return `It fooled you ${timesText(timesMissed)}. ${caughtOnText(caughtOn, aces)}, after ${daysText(daysBetweenReviews)}, it couldn’t.`;
}

/** "Still by heart after 64 days, your longest gap." */
export function longestMemoryText({ days }: LongestMemory) {
  return `Still by heart after ${daysText(days)}, your longest gap.`;
}
