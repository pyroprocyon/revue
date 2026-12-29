import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { Info, Layers } from 'lucide-react';
import { lazy, Suspense, useContext, useId, useLayoutEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { useQueryClient } from '@tanstack/react-query';
import type { DeckCard } from '../application/decks';
import { LibraryFailure, type SavedSet } from '../application/library';
import { CardPreview } from './CardPreview';
import { CardBrowserPane, SettingsPaneHeading } from './CardBrowserParts';
import { CardScreen } from './CardScreen';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { CardListEmptyState, DeckCardList, DeckCardsHeader, cardGroups } from './DeckCardList';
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
import type { useSavedSetCards, CardPages } from './useDecks';
import { savedReviewerCardQuery } from './useSavedSets';
import type { useUrlSearch } from './useUrlSearch';
import { useTwoPanes } from './useTwoPanes';
import { libraryKeys } from '../../../shared/cache/queryKeys';
import { LIBRARY_PATH } from '../../../shared/navigation/paths';
import { accentSecondaryButton } from '../../../shared/ui/buttonStyles';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { routeState } from '../../../shared/navigation/routeState';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { LibraryBackLink } from '../../../shared/ui/NavigationLink';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { PageControls } from '../../../shared/ui/PageControls';
import { LoadingPlaceholder, LoadingStatus } from '../../../shared/ui/LoadingFeedback';

const SavedReviewerSettings = lazy(() => import('./SavedReviewerSettings'));

type Props = {
  set: SavedSet;
  cards: ReturnType<typeof useSavedSetCards>;
  search: ReturnType<typeof useUrlSearch> & { searchesLoadedCards: boolean };
  showLoading: boolean;
  username: string;
  backTo: string;
  onRemoved: (title: string, restoreFocus: boolean) => void;
};

export function SavedSetBrowser({ set, cards, search, showLoading, username, backTo, onRemoved }: Readonly<Props>) {
  const location = useLocation();
  const { after, view, pageTo, cursors } = useSavedCardFilters();
  const { items, dueIds, deck, progress, unavailable, signedOut, nextCursor } = useSavedCardPage(set, username, cards);
  const [panes, wide] = useTwoPanes();
  const [compactToolbarBottom, setCompactToolbarBottom] = useState<number | null>(null);
  const heading = useDeckHeading(wide, true);
  const toolbarBottom = wide ? heading.bottom : compactToolbarBottom;
  const settings = useSetSettings();
  const { selected, phoneCard, openCard, closeCard, results } = useCardSelection(wide, items, settings.control.open);
  const question = useRef<HTMLHeadingElement>(null);
  const questionId = useId();
  const aboutId = useId();
  const settingsHeadingId = useId();
  const [aboutOpen, setAboutOpen] = useState(false);
  const removal = useRemoveSetAction({ set, username, onRemoved });
  const [measureStudyPanel, studyPanelHeight, studyPanelSlot] = useMeasuredHeight();
  const [measureCardSide, cardSideHeight, cardSide] = useMeasuredHeight();
  const studySide = useStudySidePlacement(toolbarBottom, studyPanelHeight, studyPanelSlot, cardSide);
  const studySidePinned = studySide.placement !== 'scrollsWithPage';
  const pause = useSetReviewPause(username, set);
  const startLink = useRef<HTMLAnchorElement>(null);
  const resumePressed = useRef(false);
  const requestFocus = useContext(FocusRequestContext);

  // The study link replaces Resume, so it takes the focus that Resume had. The reload shows whether there is anything to study.
  useLayoutEffect(() => {
    if (!resumePressed.current || pause.isPending || deck.archived || cards.isFetching) return;
    resumePressed.current = false;
    if (document.activeElement === document.body) requestFocus(startLink.current ?? settings.button.current);
  });

  const previewTabIndex = toolbarBottom === null ? undefined : 0;

  if (signedOut || (pause.error instanceof LibraryFailure && pause.error.reason === 'signed-out')) {
    return <SessionExpiredRedirect returnTo={LIBRARY_PATH + location.search} />;
  }
  const earlier = after === undefined ? undefined : () => pageTo(cursors.at(-1), cursors.slice(0, -1));
  const pagination = (earlier || nextCursor) && (
    <PageControls
      label="Card pages"
      onPrevious={earlier}
      onNext={nextCursor ? () => pageTo(nextCursor, [...cursors, after]) : undefined}
    />
  );
  const actions = {
    deck,
    progress,
    startLink,
    onResume: () => {
      resumePressed.current = true;
      pause.mutate(false);
    },
    resuming: pause.isPending || removal.state === 'removing',
    savedReviewer: true,
    settings: settings.control,
    settingsButton: settings.button,
  };
  const about = { id: aboutId, open: aboutOpen, onToggle: () => setAboutOpen(!aboutOpen) };
  const aboutCard = (placement: string) => (
    <div id={aboutId} hidden={!aboutOpen} className={`${placement} rounded-card pearl-card p-4 text-label`}>
      <p className="font-semibold text-saved-set">By {set.publisherName}</p>
      <p className="mt-1 text-muted wrap-anywhere">{set.description}</p>
    </div>
  );
  return (
    <WorkspacePage
      title={set.title}
      headingId="saved-set-title"
      aboveTitle={<SavedSetBack to={backTo} reviewerId={set.id} />}
      subtitle={<DeckStatus deck={deck} progress={progress ?? { dueCards: 0, newCards: 0, nextReviewDate: null }} />}
      {...(wide ? heading.headerProps : undefined)}
      pinnedHeader
    >
      {!wide && (
        <DeckToolbar
          {...actions}
          {...search}
          collectionAction={<AboutButton about={about} />}
          savedSetBack={backTo}
          stickyBottom={compactToolbarBottom}
          onHeldBottomChange={setCompactToolbarBottom}
        />
      )}
      {!settings.control.open && pause.error && (
        <ProblemMessage className="my-3">{setReviewPauseProblem(pause.error)}</ProblemMessage>
      )}
      {!wide && aboutCard('my-3')}
      {set.retired && <p className="my-2 text-label font-semibold">No longer offered · Still in your Library</p>}
      <SavedCardsFeedback
        cards={cards}
        showLoading={showLoading}
        unavailable={unavailable}
        search={search.term}
        filtered={Boolean(after)}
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
            tools={wide && <DeckListTools {...search} />}
            pagination={wide && pagination}
            besideStudyPanel={wide}
          />
          <DeckCardList
            cards={items}
            dueIds={dueIds}
            groups={cardGroups(deck, progress, search.term)}
            emptyState={
              cards.isSuccess &&
              items.length === 0 && (
                <CardListEmptyState
                  search={search.term}
                  paginated={Boolean(after)}
                  onClearSearch={search.onClearSearch}
                  whenNoCards={
                    <output className="block">
                      <MessageCard
                        icon={Layers}
                        heading="p"
                        title="No cards here"
                        actions={
                          <Link to={backTo} className={accentSecondaryButton}>
                            Open Library
                          </Link>
                        }
                      >
                        This reviewer has no cards right now.
                      </MessageCard>
                    </output>
                  }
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
        <DeckActionModal
          headingId={settingsHeadingId}
          view="settings"
          saved
          onBack={settings.close}
          onCloseGesture={settings.close}
          saving={pause.isPending || removal.state === 'removing'}
        >
          <div id={settings.control.id} className="dialog-column">
            <Suspense
              fallback={
                <>
                  <SettingsPaneHeading
                    id={settingsHeadingId}
                    title="Reviewer settings"
                    closeLabel="Close reviewer settings"
                    onClose={settings.close}
                    inSheet
                  />
                  <LoadingStatus>Loading reviewer settings…</LoadingStatus>
                </>
              }
            >
              <SavedReviewerSettings
                headingId={settingsHeadingId}
                set={set}
                removal={removal}
                paused={deck.archived}
                pause={pause}
                onClose={settings.close}
                inSheet
              />
            </Suspense>
          </div>
        </DeckActionModal>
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
  const { after } = savedReviewerCardQuery(params);
  const cursors = routeState(location).savedCardCursors ?? [];

  function pageTo(cursor: string | undefined, earlier: (string | undefined)[]) {
    const updated = new URLSearchParams(params);
    if (cursor) updated.set('cardAfter', cursor);
    else updated.delete('cardAfter');
    setParams(updated, { replace: true, state: { ...routeState(location), savedCardCursors: earlier } });
  }

  return {
    after,
    view: params.toString(),
    pageTo,
    cursors,
  };
}

function useSavedCardPage(set: SavedSet, username: string, cards: ReturnType<typeof useSavedSetCards>) {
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
    items: pages?.flatMap((batch) => batch.items) ?? [],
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
  if (unavailable) return <ProblemMessage className="mb-4">This reviewer isn’t in your Library.</ProblemMessage>;
  if (cards.data) {
    return (
      <InlineRetryPanel
        className="mb-4"
        message="Couldn’t refresh this reviewer. The cards below may be out of date."
        onRetry={() => void cards.refetch()}
        retryLabel={cards.isFetching ? 'Retrying…' : 'Try again'}
        disabled={cards.isFetching}
      />
    );
  }
  return (
    <LoadProblemCard
      className="mb-4"
      title="These cards couldn’t load"
      onRetry={() => void cards.refetch()}
      retrying={cards.isFetching}
    />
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
