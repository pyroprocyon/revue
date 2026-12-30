import { milestonesUpTo } from './aces';
import { deckMetal, type AceShare, type DeckMetal } from './examAces';

/** One topic's active cards, and the learner's Aces in all topics, with the counts from before today's reviews. */
export type TodayProgress = AceShare &
  Readonly<{
    today: string;
    keepersBeforeToday: number;
    acesBeforeToday: number;
    allAces: number;
    allAcesBeforeToday: number;
  }>;

/** `earlier` holds the milestones before this one, from the fewest Aces to the most. */
export type AceMilestoneReached = Readonly<{
  kind: 'aces';
  aces: number;
  earlier: readonly number[];
  reachedOn: string;
}>;

/** Iron comes with the deck's first Keeper. `before` is null when the deck had no Keeper before today. */
export type DeckMetalReached = Readonly<{
  kind: 'deck';
  metal: DeckMetal;
  before: DeckMetal | null;
  share: AceShare;
}>;

export type Milestone = AceMilestoneReached | DeckMetalReached;

/** The rarer one first: the learner reaches each number of Aces once, but every deck can turn gold. */
export function reachedToday(progress: TodayProgress): Milestone[] {
  return [aceMilestone(progress), newDeckMetal(progress)].filter((milestone) => milestone !== null);
}

function aceMilestone({ allAces, allAcesBeforeToday, today }: TodayProgress): AceMilestoneReached | null {
  const milestones = milestonesUpTo(allAces);
  const aces = milestones.at(-1) ?? 0;
  if (aces <= allAcesBeforeToday) return null;
  return { kind: 'aces', aces, earlier: milestones.slice(0, -1), reachedOn: today };
}

function newDeckMetal(progress: TodayProgress): DeckMetalReached | null {
  const { cards, keepers, aces, keepersBeforeToday, acesBeforeToday } = progress;
  if (keepers === 0) return null;
  const share = { cards, keepers, aces };
  const metal = deckMetal(share);
  const before =
    keepersBeforeToday === 0 ? null : deckMetal({ cards, keepers: keepersBeforeToday, aces: acesBeforeToday });
  return metal === before ? null : { kind: 'deck', metal, before, share };
}
