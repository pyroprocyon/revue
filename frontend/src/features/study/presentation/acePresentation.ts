import { cardNoun, countText } from '../../../shared/ui/cardCount';
import {
  ACES_FOR_THE_KING,
  ACES_FOR_THE_MOON_QUEEN,
  ACES_FOR_THE_QUEEN,
  ACES_FOR_THE_SUN_KING,
  reachedOn,
  type Aces,
  type Joker,
  type LongestMemory,
} from '../application/aces';
import { dateFormat } from './dateFormat';

export type Royal = 'queen' | 'king';

export type RoyalVisit = Readonly<{ key: string; who: Royal; look?: 'moon' | 'sun'; name: string; comesAt: number }>;

/** In the order they come. The Queen and the King come twice, the second time as the moon and the sun. */
export const ROYAL_VISITS: readonly RoyalVisit[] = [
  { key: 'queen', who: 'queen', name: 'The Queen of Hearts', comesAt: ACES_FOR_THE_QUEEN },
  { key: 'king', who: 'king', name: 'The King of Aces', comesAt: ACES_FOR_THE_KING },
  { key: 'moon-queen', who: 'queen', look: 'moon', name: 'The Moon Queen', comesAt: ACES_FOR_THE_MOON_QUEEN },
  { key: 'sun-king', who: 'king', look: 'sun', name: 'The Sun King', comesAt: ACES_FOR_THE_SUN_KING },
];

export function aceNoun(aces: number) {
  return aces === 1 ? 'Ace' : 'Aces';
}

/** "500 Aces" */
export function aceCountText(aces: number) {
  return `${countText(aces)} ${aceNoun(aces)}`;
}

/** "500" or "2.5k", for the corner of a card. */
export function shortAceCount(aces: number) {
  return aces < 1000 ? String(aces) : `${aces / 1000}k`;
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

/** "The Queen of Hearts, 612 of 4,000 Aces" */
export function royalText({ name, comesAt }: RoyalVisit, aces: Pick<Aces, 'count' | 'milestones' | 'today'>) {
  const cameOn = reachedOn(aces, comesAt);
  if (cameOn === null) return `${name}, ${countText(aces.count)} of ${aceCountText(comesAt)}`;
  return `${name}, ${aceCountText(comesAt)}, ${reachedOnText(cameOn, aces)}`;
}

export const NO_BREAK_SPACE = '\u00a0';

export function cardsStartedText(cards: number) {
  return `${countText(cards)} ${cardNoun(cards)} started`;
}

export function restingText(aces: number) {
  return `${countText(aces)} ${aces === 1 ? 'is' : 'are'} resting now.`;
}

export function daysStudiedText(days: number) {
  return `${countText(days)} ${dayNoun(days)} studied`;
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

function dayNoun(days: number) {
  return days === 1 ? 'day' : 'days';
}

export function daysText(days: number) {
  return `${countText(days)}${NO_BREAK_SPACE}${dayNoun(days)}`;
}

const DAY_MS = 86_400_000;

function caughtOnText(date: string, aces: Pick<Aces, 'today'>) {
  if (date === aces.today) return 'Today';
  if (Date.parse(aces.today) - Date.parse(date) === DAY_MS) return 'Yesterday';
  return `On ${reachedOnText(date, aces)}`.replaceAll(/ (?!\d{4})/g, NO_BREAK_SPACE);
}

/** "Jinx got you 3 times. On Dec 9, after 41 days, he couldn’t." */
export function jokerStoryText({ timesMissed, caughtOn, daysBetweenReviews }: Joker, aces: Pick<Aces, 'today'>) {
  return `Jinx got you ${timesText(timesMissed)}. ${caughtOnText(caughtOn, aces)}, after ${daysText(daysBetweenReviews)}, he couldn’t.`;
}

/** "Still by heart after 64 days." */
export function longestMemoryText({ days }: LongestMemory) {
  return `Still by heart after ${daysText(days)}.`;
}
