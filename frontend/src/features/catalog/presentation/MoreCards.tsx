import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useContext, useLayoutEffect, useRef } from 'react';
import type { useDeckCards } from './useDecks';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { LoadMoreStatus } from '../../../shared/ui/LoadingFeedback';
import { ReadActionButton } from '../../../shared/ui/InlineRetryPanel';

export function MoreCards({
  cards,
  onEarlier,
}: Readonly<{ cards: ReturnType<typeof useDeckCards>; onEarlier?: () => void }>) {
  const pages = cards.data?.pages;
  const button = useRef<HTMLButtonElement>(null);
  const pending = useRef<{ index: number; scrollTop: number | null } | null>(null);
  const requestFocus = useContext(FocusRequestContext);
  useLayoutEffect(() => {
    function rememberScroll() {
      if (pending.current && pending.current.scrollTop !== null) pending.current.scrollTop = window.scrollY;
    }
    window.addEventListener('scroll', rememberScroll, { passive: true });
    return () => window.removeEventListener('scroll', rememberScroll);
  }, []);
  useLayoutEffect(() => {
    if (cards.isFetchNextPageError) pending.current = null;
    const load = pending.current;
    if (!load || !pages?.[load.index]) return;
    pending.current = null;
    if (load.scrollTop !== null) {
      // WebKit can scroll upward when the final batch replaces the focused button.
      if (window.scrollY !== load.scrollTop) window.scrollTo({ top: load.scrollTop, behavior: 'instant' });
      return;
    }
    const first = pages[load.index].items[0];
    if (first && (document.activeElement === document.body || document.activeElement === button.current)) {
      requestFocus(document.querySelector<HTMLElement>(`[data-card-row="${first.id}"]`));
    }
  }, [cards.isFetchNextPageError, pages, requestFocus]);

  const loadFailed = cards.isFetchNextPageError && !cards.isFetchingNextPage;
  useToastFeedback('error', loadFailed ? 'Couldn’t load more cards.' : null, {
    detail: 'Check your connection.',
  });

  if (!cards.hasNextPage && !onEarlier) return null;
  return (
    <div className="grid gap-2 [overflow-anchor:none]">
      {onEarlier && <ReadActionButton label="Show earlier cards" onClick={onEarlier} />}
      {cards.hasNextPage && (
        <ReadActionButton
          ref={button}
          label={cards.isFetchNextPageError ? 'Try again' : 'Show more cards'}
          aria-disabled={cards.isFetching}
          aria-busy={cards.isFetching}
          onClick={(event) => {
            if (cards.isFetching || !pages) return;
            pending.current = { index: pages.length, scrollTop: event.detail === 0 ? null : window.scrollY };
            void cards.fetchNextPage({ cancelRefetch: false });
          }}
        />
      )}
      {cards.isFetchingNextPage && <LoadMoreStatus>Loading more cards…</LoadMoreStatus>}
    </div>
  );
}
