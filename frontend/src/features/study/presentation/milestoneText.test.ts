import { expect, it } from 'vitest';
import { milestonesUpTo } from '../application/aces';
import type { DeckMetal } from '../application/examAces';
import type { Milestone } from '../application/reachedToday';
import { alsoReachedText, milestoneLine, milestoneTitle } from './milestoneText';

function deck(metal: DeckMetal, keepers = 30, cards = 60): Milestone {
  return { kind: 'deck', metal, before: null, share: { cards, keepers, aces: 0 } };
}

function aces(count: number): Milestone {
  return { kind: 'aces', aces: count, earlier: milestonesUpTo(count - 1), reachedOn: '2026-12-30' };
}

it.each([
  [deck('iron', 1), 'First Keeper in this deck!', /asks this card again\.$/],
  [deck('iron', 2), 'First Keepers in this deck!', /asks these cards again\.$/],
  [deck('gold'), 'This deck turned gold!', /^Half of its cards can now wait a week or more/],
  [deck('copper', 1, 4), 'This deck turned copper!', /^1 of its 4 cards can now wait/],
  [deck('gold', 2, 3), 'This deck turned gold!', /^2 of its 3 cards can now wait/],
  [deck('gold', 44), 'This deck turned gold!', /^44 of its 60 cards can now wait/],
  [deck('platinum', 60), 'This deck turned platinum!', /^All of its cards can now wait/],
  [deck('black-steel'), 'Every card is an Ace!', /has earned a month or more off\.$/],
  [aces(1), 'Your first Ace!', /You keep the Ace, even if you forget/],
  [aces(100), '100 Aces!', /Your emerald card is on Wins now\.$/],
  [aces(4000), '4,000 Aces!', /The Queen of Hearts is on Wins now\.$/],
  [aces(12_500), '12,500 Aces!', /Your spectrum card is on Wins now\.$/],
])('says what the milestone is worth', (milestone, title, line) => {
  expect(milestoneTitle(milestone)).toBe(title);
  expect(milestoneLine(milestone)).toMatch(line);
});

it.each([
  [[aces(1)], 12, false, null],
  [[], 12, true, null],
  [[aces(1)], 1078, true, 'Day 1,078 is yours too.'],
  [[aces(100), deck('gold')], 40, false, 'This deck turned gold too.'],
  [[aces(100), deck('gold')], 40, true, 'This deck turned gold and Day 40 is yours too.'],
  [[aces(1), deck('iron', 1)], 1, true, 'This deck has its first Keeper and Day 1 is yours too.'],
  [[aces(100), deck('black-steel')], 40, false, 'Every card in this deck is an Ace too.'],
])('names what else came that day', (milestones, day, isNew, text) => {
  expect(alsoReachedText({ milestones, day, isNew })?.replaceAll('\u00a0', ' ') ?? null).toBe(text);
});
