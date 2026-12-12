import { describe, expect, it } from 'vitest';
import { decksMostDueFirst, reviewersMostDueFirst } from './collectionOrder';

describe('Library shelf order', () => {
  it('puts decks with the most cards due first and keeps the order they were made among equals', () => {
    const decks = [{ id: '1' }, { id: '2' }, { id: '3' }, { id: '9' }, { id: '10' }];
    const counts = new Map([
      ['deck-9', 2],
      ['deck-3', 7],
      ['deck-10', 2],
      ['set-1', 50],
    ]);

    expect(decksMostDueFirst(decks, counts).map(({ id }) => id)).toEqual(['3', '9', '10', '1', '2']);
  });

  it('puts reviewers with the most cards due first, then the reviewers saved earliest', () => {
    const reviewers = [
      { id: '1', savedAt: '2026-12-10T08:00:00Z' },
      { id: '7', savedAt: '2026-12-01T08:00:00Z' },
      { id: '3', savedAt: '2026-12-05T08:00:00Z' },
      { id: '9', savedAt: '2026-12-11T08:00:00Z' },
    ];
    const counts = new Map([
      ['set-9', 1],
      ['deck-7', 30],
    ]);

    expect(reviewersMostDueFirst(reviewers, counts).map(({ id }) => id)).toEqual(['9', '7', '3', '1']);
  });
});
