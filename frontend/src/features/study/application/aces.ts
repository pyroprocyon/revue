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

/** Both are milestones, so the Queen and the King come on the day the learner reaches them. */
export const ACES_FOR_THE_QUEEN = 4000;
export const ACES_FOR_THE_KING = 5000;

/**
 * `count`, `cardsStarted` and `daysStudied` include deleted cards, so they never go down. `resting` is how many of the
 * Aces won't be asked for a month or more, so it goes up and down.
 */
export type Aces = Readonly<{
  today: string;
  count: number;
  resting: number;
  cardsStarted: number;
  daysStudied: number;
  firstAceExpected: boolean;
  milestones: readonly AceMilestone[];
  jokersCaught: number;
  bestJoker: Joker | null;
  longestMemory: LongestMemory | null;
}>;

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
