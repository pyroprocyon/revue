import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { PropsWithChildren } from 'react';
import { DeckFailure, type DeckCard } from '../application/decks';
import { deckKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { removeCachedCards, showFirstCard, useDeckWrite, type CardPages } from './useDecks';

describe('account-scoped deck writes', () => {
  it.each(['success', 'signed-out'] as const)(
    'keeps replacement-account data when a %s response arrives late',
    async (outcome) => {
      const client = new QueryClient();
      let release!: () => void;
      const response = new Promise<void>((resolve) => {
        release = resolve;
      });
      const { result, unmount } = renderHook(() => useDeckWrite({ username: 'first' }), {
        wrapper: ({ children }: PropsWithChildren) => (
          <QueryClientProvider client={client}>{children}</QueryClientProvider>
        ),
      });

      let finished!: Promise<void>;
      act(() => {
        finished = result.current.run(
          async () => {
            await response;
            if (outcome === 'signed-out') throw new DeckFailure('signed-out');
          },
          () => {},
        );
      });
      unmount();

      const replacementDecks = deckKeys.list('second');
      const replacementReviews = reviewKeys.today('second');
      client.setQueryData(replacementDecks, ['new account deck']);
      client.setQueryData(replacementReviews, { due: 2 });

      release();
      await finished;

      expect(client.getQueryData(replacementDecks)).toEqual(['new account deck']);
      expect(client.getQueryState(replacementDecks)?.isInvalidated).toBe(false);
      expect(client.getQueryData(replacementReviews)).toEqual({ due: 2 });
    },
  );
});

it('shows a first card once, and as new, in a deck that was emptied with several pages loaded', async () => {
  const client = new QueryClient();
  const key = deckKeys.cardPages('learner', '7');
  const card = (id: string): DeckCard => ({
    id,
    question: `Question ${id}`,
    answer: 'Answer',
    explanation: null,
    memoryHook: null,
    source: null,
    contentVersion: 1,
  });
  const page = (id: string, nextCursor: string | null) => ({
    deck: { id: '7', title: 'Biology', cardCount: 2, archived: false },
    progress: { dueCards: 1, newCards: 1, nextReviewDate: null },
    items: [card(id)],
    dueCardIds: [],
    nextCursor,
    search: '',
  });
  client.setQueryData<CardPages>(key, { pages: [page('1', '1'), page('2', null)], pageParams: [undefined, '1'] });

  await removeCachedCards(client, key, new Set(['1', '2']));
  await showFirstCard(client, key, card('3'));

  const pages = client.getQueryData<CardPages>(key)?.pages ?? [];
  expect(pages.flatMap(({ items }) => items.map(({ id }) => id))).toEqual(['3']);
  expect(pages.map(({ deck, nextCursor }) => [deck.cardCount, nextCursor])).toEqual([[1, null]]);
  expect(pages[0].progress).toMatchObject({ dueCards: 0, newCards: 1 });
});
