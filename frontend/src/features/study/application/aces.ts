import type { ClimbMemory, PastExam } from './climb';

/** The line of the day under Your climb. `year` is null where nobody knows when the words came out. */
export type DailyQuote = Readonly<{ text: string; author: string; year: number | null }>;

export type AceMilestone = Readonly<{ aces: number; reachedOn: string }>;

/** A card the learner missed, then got right on a later day. */
export type Joker = Readonly<{
  question: string;
  timesMissed: number;
  caughtOn: string;
  daysBetweenReviews: number;
}>;

/** The card with the longest gap that ended in a right answer, not missed or edited since. Null before 10 Aces. */
export type LongestMemory = Readonly<{ question: string; days: number }>;

/** All four are milestones, so each Queen and King comes on the day the learner reaches them. */
export const ACES_FOR_THE_QUEEN = 4000;
export const ACES_FOR_THE_KING = 5000;
export const ACES_FOR_THE_MOON_QUEEN = 7500;
export const ACES_FOR_THE_SUN_KING = 10_000;

/**
 * `count`, `cardsStarted` and `daysStudied` include deleted cards, so they never go down. `resting` is how many of the
 * Aces won't be asked for a month or more, so it goes up and down. `memory` is null without a rating of a card the
 * learner still studies. An older server doesn't send `memory`, `exams` and `quote`.
 */
export type Aces = Readonly<{
  today: string;
  count: number;
  resting: number;
  cardsStarted: number;
  daysStudied: number;
  firstAceExpected: boolean;
  milestones: readonly AceMilestone[];
  /** An older server doesn't send it. `jokersCaught` counts the ones among them that the learner got right on a later day. */
  cardsMissed?: number;
  jokersCaught: number;
  bestJoker: Joker | null;
  longestMemory: LongestMemory | null;
  memory?: ClimbMemory | null;
  exams?: readonly PastExam[];
  quote?: DailyQuote;
}>;

/** The same steps as the server's `AceMilestones`. */
const FIRST_MILESTONES = [1, 25, 100, 500, 1000, 2500, ACES_FOR_THE_QUEEN, ACES_FOR_THE_KING] as const;
const LATER_MILESTONES_EVERY = 2500;

/** How many Aces bring the next card to the shelf. */
export function nextMilestone(aces: number) {
  const later = (Math.floor(aces / LATER_MILESTONES_EVERY) + 1) * LATER_MILESTONES_EVERY;
  return FIRST_MILESTONES.find((milestone) => milestone > aces) ?? later;
}

/** From the fewest Aces to the most. */
export function milestonesUpTo(aces: number) {
  const milestones: number[] = [];
  for (let next = nextMilestone(0); next <= aces; next = nextMilestone(next)) milestones.push(next);
  return milestones;
}

const FIRST_ACE_IS_NEW_FOR_DAYS = 14;
const DAY_MS = 86_400_000;

/** While the learner has one Ace, in its first two weeks. */
export function isFirstAceNew(aces: Pick<Aces, 'count' | 'milestones' | 'today'>) {
  const firstAceOn = reachedOn(aces, 1);
  if (aces.count !== 1 || firstAceOn === null) return false;
  return (Date.parse(aces.today) - Date.parse(firstAceOn)) / DAY_MS < FIRST_ACE_IS_NEW_FOR_DAYS;
}

/** The day the learner reached this milestone, or null before it. */
export function reachedOn({ milestones }: Pick<Aces, 'milestones'>, aces: number) {
  return milestones.find((milestone) => milestone.aces === aces)?.reachedOn ?? null;
}

const RAREST_FIRST = [
  [2500, 'spectrum'],
  [1000, 'diamond'],
  [500, 'ruby'],
  [100, 'emerald'],
  [25, 'sapphire'],
] as const;

export type AceFinish = (typeof RAREST_FIRST)[number][1] | 'deep-indigo';

export function aceFinish(aces: number): AceFinish {
  return RAREST_FIRST.find(([fewest]) => aces >= fewest)?.[1] ?? 'deep-indigo';
}
