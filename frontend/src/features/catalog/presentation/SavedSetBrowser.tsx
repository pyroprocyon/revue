import { ReadActionButton, ReadProblemMessage } from '../../../shared/ui/InlineRetryPanel';
import { Info } from 'lucide-react';
import { lazy, Suspense, useCallback, useContext, useId, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { DeckCard, DeckCardQuery } from '../application/decks';
import { LibraryFailure, type SavedSet } from '../application/library';
import { CardPreview } from './CardPreview';
import { CardBrowserPane } from './CardBrowserParts';
import { CardScreen } from './CardScreen';
import { CardListEmptyState, DeckCardList, DeckCardsHeader } from './DeckCardList';
import { cardToolButton } from './CardListTools';
import { DeckListTools, DeckStatus, DeckStudyPanel, DeckToolbar, useDeckHeading } from './DeckToolbar';
import { useRemoveSetAction } from './RemoveSetAction';
import { setReviewPauseProblem, useSetReviewPause } from './useSetReviewPause';
import { MoreCards } from './MoreCards';
import {
  studySideOffsets,
  belowToolbar,
  besideCardSideHeight,
  cardListBesidePanes,
  cardListColumn,
  cardSideBesideStudyPanel,
  onePane,
  paneInCardSide,
  studyPanelBesideCardList,
  twoPanes,
} from './cardBrowserLayout';
import { useMeasuredHeight } from './useMeasuredHeight';
import { studySideMarker, useStudySidePlacement } from './useStudySidePlacement';
import { useSearchesLoadedCards, type useSavedSetCards, type CardPages } from './useDecks';
import { savedReviewerCardQuery } from './useSavedSets';
import { useTwoPanes } from './useTwoPanes';
import { libraryKeys } from '../../../shared/cache/queryKeys';
import { LIBRARY_PATH } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { routeState } from '../../../shared/navigation/routeState';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { LibraryBackLink } from '../../../shared/ui/NavigationLink';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { PageControls } from '../../../shared/ui/PageControls';
import { LoadingPlaceholder, LoadingStatus } from '../../../shared/ui/LoadingFeedback';

const SavedReviewerSettings = lazy(() => import('./SavedReviewerSettings'));

type Props = {
  set: SavedSet;
  cards: ReturnType<typeof useSavedSetCards>;
  showLoading: boolean;
  username: string;
  backTo: string;
  onRemoved: (title: string, restoreFocus: boolean) => void;
};

export function SavedSetBrowser({ set, cards, showLoading, username, backTo, onRemoved }: Readonly<Props>) {
  const location = useLocation();
  const { search, dueOnly, after, view, onSearch, onDue, pageTo, cursors } = useSavedCardFilters();
  const { items, dueIds, deck, progress, unavailable, signedOut, nextCursor } = useSavedCardPage(
    set,
    username,
    { search, dueOnly, after },
    cards,
  );
  const [panes, wide] = useTwoPanes();
  const [compactToolbarBottom, setCompactToolbarBottom] = useState<number | null>(null);
  const filter = dueOnly || (progress?.dueCards ?? 0) > 0 ? { dueOnly, onChange: onDue } : undefined;
  const heading = useDeckHeading(wide, true);
  const toolbarBottom = wide ? heading.bottom : compactToolbarBottom;
  const settings = useSetSettings();
  const searchesLoadedCards = useSearchesLoadedCards(libraryKeys.cardPage, username, set.id);
  const { selected, phoneCard, openCard, closeCard, results } = useCardSelection(wide, items, settings.control.open);
  const question = useRef<HTMLHeadingElement>(null);
  const questionId = useId();
  const aboutId = useId();
  const [aboutOpen, setAboutOpen] = useState(false);
  const removal = useRemoveSetAction({ set, username, onRemoved });
  const [measureStudyPanel, studyPanelHeight, studyPanelSlot] = useMeasuredHeight();
  const [measureCardSide, cardSideHeight, cardSide] = useMeasuredHeight();
  const studySide = useStudySidePlacement(toolbarBottom, studyPanelHeight, studyPanelSlot, cardSide);
  const studySidePinned = studySide.placement !== 'scrollsWithPage';
  const pause = useSetReviewPause(username, set);
  const previewTabIndex = toolbarBottom === null ? undefined : 0;

  if (signedOut || (pause.error instanceof LibraryFailure && pause.error.reason === 'signed-out')) {
    return <SessionExpiredRedirect returnTo={LIBRARY_PATH + location.search} />;
  }
  const earlier = after === undefined ? undefined : () => pageTo(cursors.at(-1), cursors.slice(0, -1));
  const pagination = (earlier || nextCursor) && (
    <PageControls
      label="Card pages"
      compact
      className=""
      onPrevious={earlier}
      onNext={nextCursor ? () => pageTo(nextCursor, [...cursors, after]) : undefined}
    />
  );
  const actions = {
    deck,
    progress,
    onResume: () => pause.mutate(false),
    resuming: pause.isPending || removal.state === 'removing',
    savedReviewer: true,
    settings: settings.control,
    settingsButton: settings.button,
  };
  const about = { id: aboutId, open: aboutOpen, onToggle: () => setAboutOpen(!aboutOpen) };
  const aboutCard = (placement: string) => (
    <div id={aboutId} hidden={!aboutOpen} className={`${placement} rounded-card pearl-card p-4 text-support`}>
      <p className="font-semibold text-saved-set">By {set.publisherName}</p>
      <p className="mt-1 text-muted wrap-anywhere">{set.description}</p>
    </div>
  );
  const cardSearch = { term: search, onSearch, onClearSearch: () => onSearch(''), searchesLoadedCards };
  return (
    <WorkspacePage
      title={set.title}
      headingId="saved-set-title"
      aboveTitle={<SavedSetBack to={backTo} reviewerId={set.id} />}
      subtitle={<DeckStatus deck={deck} progress={progress ?? { dueCards: 0, newCards: 0, nextReviewDate: null }} />}
      {...(wide ? heading.headerProps : undefined)}
    >
      {!wide && (
        <DeckToolbar
          {...actions}
          {...cardSearch}
          collectionAction={<AboutButton about={about} />}
          savedSetBack={backTo}
          stickyBottom={compactToolbarBottom}
          onHeldBottomChange={setCompactToolbarBottom}
          filter={filter}
        />
      )}
      {!settings.control.open && pause.error && (
        <p role="alert" className="my-3">
          <InlineWarning>{setReviewPauseProblem(pause.error)}</InlineWarning>
        </p>
      )}
      {!wide && aboutCard('my-3')}
      {set.retired && <p className="my-2 text-support font-semibold">No longer offered · Still in your Library</p>}
      <SavedCardsFeedback
        cards={cards}
        showLoading={showLoading}
        unavailable={unavailable}
        search={search}
        filtered={dueOnly || Boolean(after)}
      />
      <div ref={panes} className={wide ? twoPanes : onePane} style={belowToolbar(toolbarBottom)}>
        {wide && (
          <div
            ref={measureStudyPanel}
            className={studyPanelBesideCardList(studySidePinned)}
            style={besideCardSideHeight(cardSideHeight)}
          >
            <DeckStudyPanel {...actions} about={about} />
          </div>
        )}
        <div className={wide ? cardListBesidePanes : cardListColumn}>
          <DeckCardsHeader
            tools={wide && <DeckListTools {...cardSearch} filter={filter} />}
            pagination={wide && pagination}
          />
          <DeckCardList
            cards={items}
            dueIds={dueIds}
            emptyState={
              cards.isSuccess &&
              items.length === 0 && (
                <CardListEmptyState
                  search={search}
                  paginated={Boolean(after)}
                  dueOnly={dueOnly}
                  emptyMessage="There are no cards here."
                />
              )
            }
            wide={wide}
            selectedId={selected?.id ?? null}
            onOpen={(card) => {
              settings.hide();
              openCard(card);
            }}
            resultsRef={results}
          />
        </div>
        {!wide && !unavailable && <MoreCards key={view} cards={cards} onEarlier={earlier} />}
        {wide && (
          <div
            ref={measureCardSide}
            {...studySideMarker}
            className={cardSideBesideStudyPanel(studySide.placement)}
            style={studySideOffsets(studyPanelHeight, studySide.aboveKeyboard)}
          >
            {aboutCard('shrink-0')}
            {selected && (
              <CardBrowserPane
                label="Selected card"
                tabIndex={previewTabIndex /* NOSONAR S6845: WebKit skips unfocusable scroll panes. */}
                className={paneInCardSide}
                reviewerCard
              >
                <CardPreview card={selected} questionId={questionId} savedSet />
              </CardBrowserPane>
            )}
            {settings.control.open && (
              <CardBrowserPane id={settings.control.id} label="Reviewer settings" className={paneInCardSide}>
                <Suspense fallback={<LoadingStatus>Loading reviewer settings…</LoadingStatus>}>
                  <SavedReviewerSettings
                    set={set}
                    removal={removal}
                    paused={deck.archived}
                    pause={pause}
                    onClose={settings.close}
                  />
                </Suspense>
              </CardBrowserPane>
            )}
          </div>
        )}
      </div>
      {!wide && phoneCard && (
        <CardScreen
          label={phoneCard.question}
          backLabel="Cards"
          onBack={closeCard}
          view={phoneCard.id}
          focusTarget={question}
        >
          <div className="rounded-card pearl-card p-5">
            <CardPreview card={phoneCard} questionId={questionId} questionRef={question} savedSet />
          </div>
        </CardScreen>
      )}
      {!wide && settings.control.open && (
        <CardScreen label="Reviewer settings" backLabel="Cards" view="settings" onBack={settings.close}>
          <div id={settings.control.id} className="rounded-card pearl-card p-5">
            <Suspense fallback={<LoadingStatus>Loading reviewer settings…</LoadingStatus>}>
              <SavedReviewerSettings set={set} removal={removal} paused={deck.archived} pause={pause} />
            </Suspense>
          </div>
        </CardScreen>
      )}
    </WorkspacePage>
  );
}

function SavedSetBack({ to, reviewerId }: Readonly<{ to: string; reviewerId: string }>) {
  const navigate = useNavigate();
  const state = routeState(useLocation());
  return (
    <LibraryBackLink
      to={to}
      state={{ previousCursors: state.previousCursors, returnedReviewerId: reviewerId }}
      onClick={(event) => {
        if (
          event.button === 0 &&
          !event.metaKey &&
          !event.ctrlKey &&
          !event.altKey &&
          !event.shiftKey &&
          state.fromSavedSetList
        ) {
          event.preventDefault();
          void navigate(-1);
        }
      }}
    />
  );
}

function useSetSettings() {
  const id = useId();
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  function close() {
    setOpen(false);
    requestAnimationFrame(() => {
      if (button.current) requestFocus(button.current);
    });
  }
  function toggle() {
    if (open) close();
    else setOpen(true);
  }
  return {
    control: { id, open, label: 'Reviewer settings', onToggle: toggle },
    button,
    close,
    hide: () => setOpen(false),
  };
}

function useSavedCardFilters() {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const { search, dueOnly, after } = savedReviewerCardQuery(params);
  const cursors = routeState(location).savedCardCursors ?? [];
  const changeFilter = useCallback(
    (key: 'cardQuery' | 'cardDue', value: string) => {
      const updated = new URLSearchParams(params);
      if (value) updated.set(key, value);
      else updated.delete(key);
      updated.delete('cardAfter');
      setParams(updated, { replace: true, state: { ...routeState(location), savedCardCursors: [] } });
    },
    [params, setParams, location],
  );
  const onSearch = useCallback((value: string) => changeFilter('cardQuery', value), [changeFilter]);

  function pageTo(cursor: string | undefined, earlier: (string | undefined)[]) {
    const updated = new URLSearchParams(params);
    if (cursor) updated.set('cardAfter', cursor);
    else updated.delete('cardAfter');
    setParams(updated, { replace: true, state: { ...routeState(location), savedCardCursors: earlier } });
  }

  return {
    search,
    dueOnly,
    after,
    view: params.toString(),
    onSearch,
    onDue: (value: boolean) => changeFilter('cardDue', value ? '1' : ''),
    pageTo,
    cursors,
  };
}

function useSavedCardPage(
  set: SavedSet,
  username: string,
  query: DeckCardQuery,
  cards: ReturnType<typeof useSavedSetCards>,
) {
  const client = useQueryClient();
  const failure = cards.error instanceof LibraryFailure ? cards.error.reason : undefined;
  const unavailable = failure === 'unavailable';
  const pages = unavailable ? undefined : cards.data?.pages;
  const page =
    pages?.[0] ??
    client
      .getQueriesData<CardPages>({ queryKey: libraryKeys.cardPages(username, set.id) })
      .find(([, cached]) => cached)?.[1]?.pages[0];
  const deck = page?.deck ?? {
    id: set.id,
    title: set.title,
    cardCount: set.cardCount,
    archived: set.reviewsPaused ?? false,
  };
  return {
    cards,
    unavailable,
    signedOut: failure === 'signed-out',
    items: deck.archived && query.dueOnly ? [] : (pages?.flatMap((batch) => batch.items) ?? []),
    dueIds: new Set(deck.archived ? [] : pages?.flatMap((batch) => batch.dueCardIds)),
    deck,
    progress: unavailable ? undefined : page?.progress,
    nextCursor: pages?.at(-1)?.nextCursor,
  };
}

function useCardSelection(wide: boolean, items: DeckCard[], settingsOpen: boolean) {
  const requestFocus = useContext(FocusRequestContext);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [phoneCardId, setPhoneCardId] = useState<string | null>(null);
  const results = useRef<HTMLElement>(null);
  const selected = settingsOpen ? undefined : (items.find((card) => card.id === selectedId) ?? items[0]);
  const phoneCard = items.find((card) => card.id === phoneCardId);
  if (wide && phoneCardId !== null) setPhoneCardId(null);

  function openCard(card: DeckCard) {
    setSelectedId(card.id);
    if (!wide) setPhoneCardId(card.id);
  }

  function closeCard() {
    const id = phoneCardId;
    setPhoneCardId(null);
    requestAnimationFrame(() => {
      const row = id && results.current?.querySelector<HTMLElement>(`[data-card-row="${id}"]`);
      if (results.current) requestFocus(row || results.current);
    });
  }

  return { selected, phoneCard, openCard, closeCard, results };
}

function SavedCardsFeedback({
  cards,
  showLoading,
  unavailable,
  search,
  filtered,
}: Readonly<{
  cards: ReturnType<typeof useSavedSetCards>;
  showLoading: boolean;
  unavailable: boolean;
  search: string;
  filtered: boolean;
}>) {
  if (cards.isPending) {
    if (!showLoading) return null;
    return search || filtered ? (
      <LoadingStatus>{search ? 'Searching cards…' : 'Loading cards…'}</LoadingStatus>
    ) : (
      <LoadingPlaceholder kind="rows" blue>
        Loading cards…
      </LoadingPlaceholder>
    );
  }
  if (!unavailable && (!cards.isError || cards.isFetchNextPageError)) return null;
  return (
    <div className="mb-4">
      <ReadProblemMessage className="mb-2">
        {unavailable
          ? 'This reviewer isn’t in your Library.'
          : 'Couldn’t load these cards. Check your connection and try again.'}
      </ReadProblemMessage>
      {!unavailable && <ReadActionButton onClick={() => void cards.refetch()} disabled={cards.isFetching} />}
    </div>
  );
}

function AboutButton({ about }: Readonly<{ about: { id: string; open: boolean; onToggle: () => void } }>) {
  return (
    <button
      type="button"
      title="About this reviewer"
      aria-label="About this reviewer"
      aria-expanded={about.open}
      aria-controls={about.id}
      className={cardToolButton}
      onClick={about.onToggle}
    >
      <Info aria-hidden="true" className="size-5" />
    </button>
  );
}
