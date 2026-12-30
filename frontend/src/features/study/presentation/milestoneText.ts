import { countText, NON_BREAKING_SPACE } from '../../../shared/ui/cardCount';
import { aceFinish } from '../application/aces';
import type { AceShare } from '../application/examAces';
import type { AceMilestoneReached, DeckMetalReached, Milestone } from '../application/reachedToday';
import { aceCountText, keeperNoun, ROYAL_VISITS } from './acePresentation';

const SMALLEST_SHARE = {
  copper: { share: 1 / 6, words: 'One in six' },
  silver: { share: 1 / 3, words: 'A third' },
  gold: { share: 1 / 2, words: 'Half' },
  platinum: { share: 3 / 4, words: 'Three in four' },
} as const;
const CLOSE_ENOUGH = 0.025;

export function milestoneTitle(milestone: Milestone) {
  if (milestone.kind === 'aces') return milestone.aces === 1 ? 'Your first Ace!' : `${aceCountText(milestone.aces)}!`;
  const { metal, share } = milestone;
  if (metal === 'iron') return `First ${keeperNoun(share.keepers)} in this deck!`;
  return metal === 'black-steel' ? 'Every card is an Ace!' : `This deck turned ${metal}!`;
}

export function milestoneLine(milestone: Milestone) {
  return milestone.kind === 'aces' ? acesLine(milestone) : deckLine(milestone);
}

function acesLine({ aces }: AceMilestoneReached) {
  if (aces === 1)
    return 'It can sit out your reviews for a month or more. You keep the Ace, even if you forget the answer later.';
  const royal = ROYAL_VISITS.find(({ comesAt }) => comesAt === aces);
  const newCard = royal?.name ?? `Your ${aceFinish(aces)} card`;
  return `Earned across all your decks. ${newCard} is on Wins now.`;
}

function deckLine({ metal, share }: DeckMetalReached) {
  if (metal === 'iron')
    return `Revue can wait a week or more before it asks ${share.keepers === 1 ? 'this card' : 'these cards'} again.`;
  if (metal === 'black-steel') return 'Every card in this deck has earned a month or more off.';
  return `${keepersOfCards(share, SMALLEST_SHARE[metal])} can now wait a week or more for a review.`;
}

function keepersOfCards({ keepers, cards }: AceShare, smallest: Readonly<{ share: number; words: string }>) {
  if (keepers === cards) return 'All of its cards';
  const isClose = keepers / cards - smallest.share < CLOSE_ENOUGH;
  return isClose ? `${smallest.words} of its cards` : `${countText(keepers)} of its ${countText(cards)} cards`;
}

function alsoText({ metal, share }: DeckMetalReached) {
  if (metal === 'iron') return `This deck has its first ${keeperNoun(share.keepers)}`;
  return metal === 'black-steel' ? 'Every card in this deck is an Ace' : `This deck turned ${metal}`;
}

export function alsoReachedText({
  day,
  isNew,
  milestones: [onStage, other],
}: Readonly<{ day: number; isNew: boolean; milestones: readonly Milestone[] }>) {
  if (!onStage) return null;
  const deck = other?.kind === 'deck' ? alsoText(other) : null;
  const newDay = isNew ? `Day${NON_BREAKING_SPACE}${countText(day)} is yours` : null;
  const both = [deck, newDay].filter((text) => text !== null).join(' and ');
  return both ? `${both} too.` : null;
}
