import { expect, it } from 'vitest';
import { deckCollectionLink } from './collectionItem';

it('keeps one link per deck so its tile does not redraw, and makes a new one when the deck changes', () => {
  const deck = { id: '7', title: 'Biology', cardCount: 12, archived: false };
  const link = deckCollectionLink(deck);

  expect(deckCollectionLink(deck)).toBe(link);
  expect(deckCollectionLink({ ...deck, title: 'Biology finals', archived: true })).toMatchObject({
    title: 'Biology finals',
    archived: true,
  });
});
