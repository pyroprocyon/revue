import { expect, it } from 'vitest';
import { deckMetal, strongestFirst, type DeckAces } from './examAces';

const deck = (id: string, aces: number, cards: number): DeckAces => ({ id, aces, cards });

it.each([
  [1, 100, 'iron'],
  [19, 120, 'iron'],
  [20, 120, 'copper'],
  [39, 120, 'copper'],
  [40, 120, 'silver'],
  [59, 120, 'silver'],
  [60, 120, 'gold'],
  [89, 120, 'gold'],
  [90, 120, 'platinum'],
  [119, 120, 'platinum'],
  [1, 1, 'black-steel'],
])('gives a deck with %i of %i Aces the %s plate', (aces, cards, metal) => {
  expect(deckMetal(deck('deck-1', aces, cards))).toBe(metal);
});

it('puts the largest share first, then the most Aces, then the order it was given', () => {
  const decks = [
    deck('none', 0, 9),
    deck('small', 1, 2),
    deck('empty', 0, 30),
    deck('large', 10, 20),
    deck('all', 3, 3),
  ];
  expect(strongestFirst(decks).map(({ id }) => id)).toEqual(['all', 'large', 'small', 'none', 'empty']);
});
