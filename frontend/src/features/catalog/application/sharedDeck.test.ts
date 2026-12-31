import { expect, it } from 'vitest';
import { linkPreviewText } from './sharedDeck';

// SharedDeckPageTests pins the same lines for the server's preview.
it.each([
  [5000, '5,000 cards from ana. Try 5 free, no account needed.'],
  [6, '6 cards from ana. Try 5 free, no account needed.'],
  [5, '5 cards from ana. Try them all free, no account needed.'],
  [4, '4 cards from ana.'],
  [1, '1 card from ana.'],
])('previews a deck of %i cards as the server does', (cardCount, expected) => {
  expect(linkPreviewText(cardCount, 'ana', 5)).toBe(expected);
});
