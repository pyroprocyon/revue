import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
  type SubmitEvent,
} from 'react';
import type { DeckCard } from '../application/decks';
import { ButtonRow } from '../../../shared/ui/LayoutParts';
import { textButton } from '../../../shared/ui/buttonStyles';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { ReadActionButton } from '../../../shared/ui/InlineRetryPanel';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { noMatchesText } from '../../../shared/ui/SearchResultStatus';
import { CardSearchField } from './DeckSearch';
import type { useDeckCards } from './useDecks';
import { SERVER_SEARCH_DELAY_MS } from './useUrlSearch';

/** Cards picked in a checklist. They outlive the rows, because a search or a page can hide a picked card. */
export type Picks = ReadonlyMap<string, DeckCard>;

type CardPages = ReturnType<typeof useDeckCards>;

const NO_CARDS: Picks = new Map();

/**
 * A pick from beyond the loaded cards keeps its row once unchecked. Removing it took focus with it and left no way to
 * pick the card again without searching.
 */
export function usePicksOutsideList(
  picked: Picks,
  shownIds: ReadonlySet<string>,
  term: string,
  showsWholeDeck = false,
) {
  const [kept, setKept] = useState(NO_CARDS);
  const unshownPicks = [...picked.values()].filter((card) => !shownIds.has(card.id));
  // A card missing from the whole deck was deleted, so it must not return while the next refresh loads.
  if (showsWholeDeck && kept.size > 0) setKept(NO_CARDS);
  const newlyKept = term || showsWholeDeck ? [] : unshownPicks.filter((card) => !kept.has(card.id));
  if (newlyKept.length > 0) setKept(new Map([...kept, ...newlyKept.map((card) => [card.id, card] as const)]));
  return {
    keptRows: term || showsWholeDeck ? [] : [...kept.values(), ...newlyKept].filter((card) => !shownIds.has(card.id)),
    hiddenCount: term ? unshownPicks.length : 0,
  };
}

/** Focus fell to the page when Show more cards went away with the last page, so it moves to the first new card. */
export function useShowMoreCards(
  cards: CardPages,
  list: RefObject<HTMLElement | null>,
  alreadyListed: (card: DeckCard) => boolean,
) {
  const button = useRef<HTMLButtonElement>(null);
  const morePage = useRef<number | null>(null);
  const isAlreadyListed = useRef(alreadyListed);
  const pages = cards.data?.pages;
  useLayoutEffect(() => {
    isAlreadyListed.current = alreadyListed;
  });
  useLayoutEffect(() => {
    if (cards.isFetchNextPageError) morePage.current = null;
    const index = morePage.current;
    if (index === null || !pages?.[index]) return;
    morePage.current = null;
    if (document.activeElement !== document.body && document.activeElement !== button.current) return;
    const firstNew = pages[index].items.find((card) => !isAlreadyListed.current(card));
    const boxes = [...(list.current?.querySelectorAll('input') ?? [])];
    const target = boxes.find((box) => box.closest('label')?.dataset.pickerCard === firstNew?.id);
    (target && !target.disabled ? target : (button.current ?? boxes.findLast((box) => !box.disabled)))?.focus();
  }, [cards.isFetchNextPageError, list, pages]);

  if (!cards.hasNextPage) return null;
  return {
    ref: button,
    loading: cards.isFetchingNextPage,
    failed: cards.isFetchNextPageError,
    onLoad: () => {
      morePage.current = pages?.length ?? null;
      void cards.fetchNextPage();
    },
  };
}

export function MoreCardsButton({
  ref,
  loading,
  failed,
  onLoad,
}: Readonly<{ ref: Ref<HTMLButtonElement>; loading: boolean; failed: boolean; onLoad: () => void }>) {
  return (
    <div className="px-4 py-1">
      {failed && <ProblemMessage className="pt-2">More cards couldn’t load. Try again.</ProblemMessage>}
      <button
        ref={ref}
        type="button"
        aria-disabled={loading}
        onClick={() => {
          if (!loading) onLoad();
        }}
        className={`${textButton} w-full aria-disabled:text-muted`}
      >
        {loading ? 'Loading more cards…' : 'Show more cards'}
      </button>
    </div>
  );
}

export function HiddenPicksNote({ count }: Readonly<{ count: number }>) {
  if (count === 0) return null;
  return (
    <p className="mt-3 text-label text-muted">
      {count === 1
        ? '1 more selected card is hidden by your search.'
        : `${count} more selected cards are hidden by your search.`}
    </p>
  );
}

/** When the focused control left the page, the learner goes on at the first card they can pick, or in the search. */
export function recoverListFocus(list: HTMLElement | null) {
  if (document.activeElement !== document.body) return;
  const search = list?.closest('dialog')?.querySelector<HTMLInputElement>('[type=search]');
  (list?.querySelector<HTMLInputElement>('input:enabled') ?? search)?.focus({ preventScroll: true });
}

export function CardPickerStatus({
  cards,
  term,
  empty,
  list,
}: Readonly<{ cards: CardPages; term: string; empty: boolean; list: RefObject<HTMLElement | null> }>) {
  const retried = useRef(false);
  const retryButton = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!retried.current || cards.isFetching) return;
    retried.current = false;
    // Try again leaves the page while the cards load.
    if (cards.isSuccess) recoverListFocus(list.current);
    else if (document.activeElement === document.body) retryButton.current?.focus();
  }, [cards.isFetching, cards.isSuccess, list]);
  let status: ReactNode = null;
  if (cards.isPending) status = <LoadingStatus>{term ? 'Searching cards…' : 'Loading cards…'}</LoadingStatus>;
  else if (cards.isError && !cards.isFetchNextPageError) {
    status = (
      <>
        <ProblemMessage>Cards couldn’t load. Check your connection and try again.</ProblemMessage>
        <ButtonRow className="mt-3">
          <ReadActionButton
            ref={retryButton}
            onClick={() => {
              retried.current = true;
              void cards.refetch();
            }}
            disabled={cards.isFetching}
          />
        </ButtonRow>
      </>
    );
  } else if (empty)
    status = <p className="text-label text-muted">{term ? noMatchesText('cards', term) : 'This deck has no cards.'}</p>;
  return status && <div className="px-4 py-3">{status}</div>;
}

export function CardPickerSearch({
  initialTerm = '',
  searchesLoadedCards,
  onSearch,
  onSubmit,
}: Readonly<{
  initialTerm?: string;
  searchesLoadedCards: boolean;
  onSearch: (term: string) => void;
  onSubmit?: () => void;
}>) {
  const [value, setValue] = useState(initialTerm);
  const [composing, setComposing] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const delay = searchesLoadedCards ? 0 : SERVER_SEARCH_DELAY_MS;
  useEffect(() => {
    if (composing) return;
    const timer = window.setTimeout(() => onSearch(value.trim()), delay);
    return () => window.clearTimeout(timer);
  }, [composing, delay, onSearch, value]);

  function search(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (composing) return;
    onSearch(value.trim());
    onSubmit?.();
  }

  return (
    <form role="search" aria-label="Search this deck" onSubmit={search} className="mb-3">
      <CardSearchField
        ref={field}
        value={value}
        onChange={(event) => setValue(event.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onClear={() => {
          setValue('');
          onSearch('');
          field.current?.focus();
        }}
      />
    </form>
  );
}
