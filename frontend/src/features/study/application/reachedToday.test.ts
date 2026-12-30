import { describe, expect, it } from 'vitest';
import { reachedToday, type TodayProgress } from './reachedToday';

const nothingNew: TodayProgress = {
  today: '2026-12-30',
  cards: 60,
  keepers: 0,
  keepersBeforeToday: 0,
  aces: 0,
  acesBeforeToday: 0,
  allAces: 0,
  allAcesBeforeToday: 0,
};

function newMetal(progress: Partial<TodayProgress>) {
  const [milestone] = reachedToday({ ...nothingNew, ...progress });
  return milestone?.kind === 'deck' ? [milestone.before, milestone.metal] : null;
}

function newAces(allAcesBeforeToday: number, allAces: number) {
  const [milestone] = reachedToday({ ...nothingNew, allAces, allAcesBeforeToday });
  return milestone?.kind === 'aces' ? [...milestone.earlier, milestone.aces] : null;
}

describe('a deck', () => {
  it.each([
    ['its first Keeper', { keepers: 1 }, [null, 'iron']],
    ['one card short of copper', { keepers: 9, keepersBeforeToday: 8 }, null],
    ['copper', { keepers: 10, keepersBeforeToday: 9 }, ['iron', 'copper']],
    ['no metal twice', { keepers: 11, keepersBeforeToday: 10 }, null],
    ['two metals in one day', { keepers: 30, keepersBeforeToday: 19 }, ['copper', 'gold']],
    ['a metal on its first day', { cards: 5, keepers: 1 }, [null, 'copper']],
    ['one card short of all Aces', { keepers: 60, keepersBeforeToday: 60, aces: 59, acesBeforeToday: 58 }, null],
    [
      'its last Ace',
      { keepers: 60, keepersBeforeToday: 60, aces: 60, acesBeforeToday: 59 },
      ['platinum', 'black-steel'],
    ],
    ['no card left', { cards: 0 }, null],
  ])('reaches %s', (_, progress, expected) => {
    expect(newMetal(progress)).toEqual(expected);
  });
});

it.each([
  [0, 0, null],
  [0, 1, [1]],
  [1, 24, null],
  [24, 26, [1, 25]],
  [20, 101, [1, 25, 100]],
  [100, 101, null],
  [4999, 5000, [1, 25, 100, 500, 1000, 2500, 4000, 5000]],
])('reaches a milestone between %i and %i Aces only when one lies there', (before, now, expected) => {
  expect(newAces(before, now)).toEqual(expected);
});

it('puts the Aces before the deck', () => {
  const milestones = reachedToday({
    ...nothingNew,
    keepers: 30,
    keepersBeforeToday: 29,
    allAces: 100,
    allAcesBeforeToday: 99,
  });
  expect(milestones.map(({ kind }) => kind)).toEqual(['aces', 'deck']);
});
