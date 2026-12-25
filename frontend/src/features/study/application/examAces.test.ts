import { expect, it } from 'vitest';
import { aceBadge, deckMetal, examTotals, strongestFirst, type DeckAces } from './examAces';

const deck = (id: string, keepers: number, aces: number, cards: number): DeckAces => ({ id, keepers, aces, cards });

it.each([
  [1, 0, 100, 'iron'],
  [19, 0, 120, 'iron'],
  [20, 0, 120, 'copper'],
  [39, 0, 120, 'copper'],
  [40, 0, 120, 'silver'],
  [59, 0, 120, 'silver'],
  [60, 0, 120, 'gold'],
  [89, 60, 120, 'gold'],
  [90, 0, 120, 'platinum'],
  [120, 0, 120, 'platinum'],
  [120, 119, 120, 'platinum'],
  [1, 1, 1, 'black-steel'],
])('gives a deck with %i Keepers and %i Aces of %i cards the %s plate', (keepers, aces, cards, metal) => {
  expect(deckMetal(deck('deck-1', keepers, aces, cards))).toBe(metal);
});

it.each([
  [1, 480, 'thin'],
  [159, 480, 'thin'],
  [160, 480, 'medium'],
  [319, 480, 'medium'],
  [320, 480, 'thick'],
  [479, 480, 'thick'],
  [480, 480, 'diamond'],
  [1, 1, 'diamond'],
])('gives %i Aces of %i cards the %s badge', (aces, cards, badge) => {
  expect(aceBadge(deck('deck-1', cards, aces, cards))).toBe(badge);
});

it('adds up an exam’s decks', () => {
  expect(examTotals([deck('one', 14, 6, 20), deck('two', 3, 0, 9)])).toEqual({ cards: 29, keepers: 17, aces: 6 });
  expect(examTotals([])).toEqual({ cards: 0, keepers: 0, aces: 0 });
});

it('puts the largest share of Keepers first, then of Aces, then the most Keepers, then the order it was given', () => {
  const decks = [
    deck('none', 0, 0, 9),
    deck('small', 2, 0, 4),
    deck('empty', 0, 0, 30),
    deck('large', 10, 0, 20),
    deck('two Aces', 10, 2, 20),
    deck('no Aces', 3, 0, 3),
    deck('all Aces', 3, 3, 3),
  ];
  expect(strongestFirst(decks).map(({ id }) => id)).toEqual([
    'all Aces',
    'no Aces',
    'two Aces',
    'large',
    'small',
    'none',
    'empty',
  ]);
});
