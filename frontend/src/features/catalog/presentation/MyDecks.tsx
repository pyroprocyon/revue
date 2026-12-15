import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { EmptyStatePanel } from '../../../shared/ui/EmptyStatePanel';
import { SearchResultStatus } from '../../../shared/ui/SearchResultStatus';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useContext, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { useDueCounts } from '../../../shared/product/dueCounts';
import { decksMostDueFirst } from './collectionOrder';
import { Plus } from 'lucide-react';
import { Link, useOutletContext } from 'react-router';
import { DeckFailure, type Deck } from '../application/decks';
import type { useDecks } from './useDecks';
import { CollectionGrid } from './CollectionGrid';
import { CollectionMoreButton } from './CollectionMoreButton';
import { CollectionSearch } from './CollectionSearch';
import { CollectionStatusMenu } from './CollectionStatusMenu';
import { DeckCarousel } from './DeckCarousel';
import { DeferredDeckActions } from './DeferredDeckActions';
import { useActionLongPress } from './useActionLongPress';
import type { CollectionLinkItem } from './collectionItem';
import { LIBRARY_PATH, NEW_DECK_PATH } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { indigoGlassFill, pillPaddingY, secondaryButton } from '../../../shared/ui/buttonStyles';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import type { DeckGroup, LibraryBrowsing } from './LibraryBrowsingLayout';
import { DECKS_UNAVAILABLE_TEXT, decksUnavailable } from './decksUnavailable';
import type { PageSelection } from './LibraryActionsMenu';
import { LibrarySearchRow } from './LibrarySearchRow';
import { useListNotice } from './useListNotice';

export function CreateDeckLink() {
  return (
    <Link
      to={NEW_DECK_PATH}
      className={`create-deck-link pressable inline-flex min-h-target max-w-full items-center justify-center gap-1.5 rounded-full border border-transparent px-4 ${pillPaddingY} text-center text-body font-semibold @max-[20rem]:min-h-target-fixed @max-[20rem]:px-2 @max-[20rem]:text-label ${indigoGlassFill}`}
    >
      <Plus aria-hidden="true" className="size-4 shrink-0" />
      <span className="min-w-0 wrap-anywhere">Create a deck</span>
    </Link>
  );
}

export function MyDecks({
  decks,
  fillsScreen,
  onManage,
  selection,
}: Readonly<{
  decks: ReturnType<typeof useDecks>;
  fillsScreen: boolean;
  onManage: () => void;
  selection: PageSelection;
}>) {
  const [notice, setNotice] = useListNotice(selection.open);
  useToastFeedback('success', notice || null);
  if (decks.error instanceof DeckFailure && decks.error.reason === 'signed-out') {
    return <SessionExpiredRedirect returnTo={LIBRARY_PATH} />;
  }
  const unavailable = decksUnavailable(decks.error);
  const loadMessage = unavailable
    ? DECKS_UNAVAILABLE_TEXT
    : 'Your decks couldn’t load. Check your connection and try again.';
  return (
    <section aria-labelledby="my-decks-heading" className={fillsScreen ? undefined : 'mb-10'}>
      <h2 id="my-decks-heading" className="sr-only">
        My decks
      </h2>
      {!decks.data && <LibrarySearchRow />}
      {decks.data && (
        <>
          <DeckList
            decks={decks.data}
            fillsScreen={fillsScreen}
            onChanged={setNotice}
            onManage={() => {
              setNotice('');
              onManage();
            }}
            readNeedsCheck={decks.isError || decks.isPaused}
            selection={selection}
          />
          {decks.data.length === 0 && (
            <EmptyStatePanel
              className="library-empty-state"
              description="Make private flashcards for a class or exam."
              actions={<CreateDeckLink />}
            />
          )}
        </>
      )}
      {decks.isError && (
        <InlineRetryPanel
          className={decks.data ? 'mt-4' : undefined}
          message={decks.data ? 'Your decks couldn’t refresh. Check your connection and try again.' : loadMessage}
          onRetry={() => void decks.refetch()}
          retryLabel={decks.isFetching ? 'Retrying…' : 'Retry decks'}
          disabled={decks.isFetching}
        >
          {!decks.data && !unavailable && <CreateDeckLink />}
        </InlineRetryPanel>
      )}
      {decks.isPending && (
        <WhenSlow>
          <LoadingStatus>Loading your decks…</LoadingStatus>
        </WhenSlow>
      )}
    </section>
  );
}

const groupOf = (deck: Deck): DeckGroup => (deck.archived ? 'paused' : 'active');

function DeckList({
  decks,
  fillsScreen,
  onChanged,
  onManage,
  readNeedsCheck,
  selection,
}: Readonly<{
  decks: readonly Deck[];
  fillsScreen: boolean;
  onChanged: (notice: string) => void;
  onManage: () => void;
  readNeedsCheck: boolean;
  selection: PageSelection;
}>) {
  const { username, search, deckGroup, openedDeckId, searchDecks, showDeckGroup, rememberOpenedDeck } =
    useOutletContext<LibraryBrowsing>();
  const [deckForActions, setDeckForActions] = useState<Deck | null>(null);
  const actionsTrigger = useRef<HTMLElement | null>(null);
  const [returnDeckId] = useState(openedDeckId);
  const [returnGroup, setReturnGroup] = useState(() => {
    const returned = decks.find((deck) => deck.id === returnDeckId);
    return returned ? groupOf(returned) : null;
  });
  const list = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const pausedCount = decks.filter((deck) => deck.archived).length;
  const group = pausedCount > 0 ? (returnGroup ?? deckGroup) : 'active';
  const term = search.trim().toLowerCase();
  const { counts } = useDueCounts();
  const ordered = useMemo(() => decksMostDueFirst(decks, counts), [decks, counts]);
  const found = term ? ordered.filter((deck) => deck.title.toLowerCase().includes(term)) : ordered;
  const matches = found.filter((deck) => groupOf(deck) === group);
  const otherGroupMatches = found.length - matches.length;
  const startIndex = Math.max(
    0,
    matches.findIndex((deck) => deck.id === openedDeckId),
  );

  const longPress = useActionLongPress(openActions);

  function openActions(id: string, trigger: HTMLElement) {
    const deck = matches.find((item) => item.id === id);
    if (!deck) return;
    actionsTrigger.current = trigger;
    setDeckForActions(deck);
    onManage();
  }

  function closeActions() {
    const trigger = selection.open ? selection.trigger.current : actionsTrigger.current;
    setDeckForActions(null);
    selection.onClose();
    requestAnimationFrame(() => {
      const fallback = searchInput.current ?? list.current?.querySelector<HTMLElement>('[data-deck-more]');
      requestFocus(
        trigger?.getClientRects().length ? trigger : (fallback ?? document.querySelector('.library-page h1')),
      );
    });
  }

  function actionButton(item: CollectionLinkItem) {
    return <CollectionMoreButton title={item.title} onOpen={(button) => openActions(item.id, button)} />;
  }

  useEffect(() => {
    if (returnGroup !== null && returnGroup !== deckGroup) showDeckGroup(returnGroup);
  }, [returnGroup, deckGroup, showDeckGroup]);

  useEffect(() => {
    if (returnDeckId === null) return;
    const frame = requestAnimationFrame(() => {
      const links = list.current?.querySelectorAll<HTMLAnchorElement>('a[data-library-deck]') ?? [];
      const returnedLink = Array.from(links).find(
        (link) => link.dataset.libraryDeck === returnDeckId && link.getClientRects().length > 0,
      );
      requestFocus(returnedLink ?? searchInput.current);
    });
    return () => cancelAnimationFrame(frame);
  }, [requestFocus, returnDeckId]);

  function chooseGroup(next: DeckGroup) {
    setReturnGroup(null);
    showDeckGroup(next);
  }

  function openDeck(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    const id = event.currentTarget.dataset.libraryDeck;
    if (id) rememberOpenedDeck(id);
  }

  const searchBox = (decks.length > 1 || search) && (
    <CollectionSearch
      label="Search decks"
      placeholder="Search"
      clearLabel="Clear deck search"
      value={search}
      onChange={searchDecks}
      inputRef={searchInput}
    />
  );
  return (
    <div ref={list} className="deck-action-targets" {...longPress}>
      <LibrarySearchRow>
        {pausedCount > 0 ? (
          <CollectionStatusMenu
            group={group}
            counts={{ active: decks.length - pausedCount, paused: pausedCount }}
            onChoose={chooseGroup}
          >
            {searchBox}
          </CollectionStatusMenu>
        ) : (
          searchBox
        )}
      </LibrarySearchRow>
      {term && (
        <SearchResultStatus hasMatches={matches.length > 0}>
          {searchResult(matches.length, decks.length, group, otherGroupMatches)}
        </SearchResultStatus>
      )}
      {matches.length === 0 && term && otherGroupMatches > 0 && (
        <button
          type="button"
          className={`${secondaryButton} mt-2`}
          onClick={() => chooseGroup(group === 'paused' ? 'active' : 'paused')}
        >
          Show {group === 'paused' ? 'active' : 'paused'} decks
        </button>
      )}
      {decks.length > 0 && matches.length === 0 && !term && (
        <p className="py-2 text-body text-muted">No active decks. Resume one from Paused, or create a deck.</p>
      )}
      {matches.length > 0 && (
        <>
          <DeckCarousel
            decks={matches}
            fillsScreen={fillsScreen}
            restartKey={`${group}:${term}`}
            startIndex={startIndex}
            onOpen={openDeck}
            deckActions={actionButton}
          />
          <CollectionGrid decks={matches} onOpen={openDeck} deckActions={actionButton} />
        </>
      )}
      {(deckForActions || selection.open) && (
        <DeferredDeckActions
          deck={deckForActions}
          latestDeck={decks.find(({ id }) => id === deckForActions?.id)}
          choices={deckForActions ? matches.filter(({ archived }) => archived === deckForActions.archived) : matches}
          matching={Boolean(term)}
          username={username}
          onClose={closeActions}
          onChanged={onChanged}
          readNeedsCheck={readNeedsCheck}
        />
      )}
    </div>
  );
}

function searchResult(found: number, total: number, group: DeckGroup, inOtherGroup: number) {
  if (found > 0) return `Found ${found} of ${total} decks.`;
  if (inOtherGroup === 0) return 'No decks match your search.';
  const other = group === 'paused' ? 'active' : 'paused';
  return `No ${group} decks match. ${inOtherGroup} ${other} ${inOtherGroup === 1 ? 'deck matches' : 'decks match'}.`;
}
