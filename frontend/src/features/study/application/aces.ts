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

/** `count` can be lower than a milestone, because deleting cards never takes a milestone away. */
export type Aces = Readonly<{
  today: string;
  count: number;
  cardsStarted: number;
  daysStudied: number;
  firstAceExpected: boolean;
  milestones: readonly AceMilestone[];
  jokersCaught: number;
  bestJoker: Joker | null;
  longestMemory: LongestMemory | null;
}>;

const RAREST_FIRST = [
  [5000, 'spectrum'],
  [4000, 'onyx-pink'],
  [3000, 'onyx-cyan'],
  [2000, 'onyx-violet'],
  [1000, 'diamond'],
  [500, 'ruby'],
  [100, 'emerald'],
  [25, 'bright-indigo'],
] as const;

export type AceFinish = (typeof RAREST_FIRST)[number][1] | 'deep-indigo';

export function aceFinish(aces: number): AceFinish {
  return RAREST_FIRST.find(([fewest]) => aces >= fewest)?.[1] ?? 'deep-indigo';
}
