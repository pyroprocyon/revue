import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import type { PropsWithChildren } from 'react';
import { DeckFailure } from '../application/decks';
import { deckKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { useDeckWrite } from './useDecks';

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
