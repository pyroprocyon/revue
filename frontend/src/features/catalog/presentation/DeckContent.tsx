import { randomUuid } from '../../../shared/randomUuid';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { ChevronRight, ClipboardPaste, Pencil, Target, Trash2 } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { showCardDeletionToast } from './CardDeletionNotices';
import { useDeckDraftGuard } from './UnsavedDeckChanges';
import {
  Suspense,
  lazy,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ComponentProps,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation, useNavigate } from 'react-router';
import {
  DeckFailure,
  type CardDeletion,
  type CardDraft,
  type Deck,
  type DeckCard,
  type DeckList,
  type DeckProgress,
  type PracticeSuggestion,
} from '../application/decks';
import { draftOf } from './cardDraft';
import type { CardActionOpening } from './CardActionsDialog';
import { DeferredCardActions } from './DeferredCardActions';
import { DeferredFocusPractice } from './DeferredFocusPractice';
import { PracticeSuggestionRow, showsPracticeAction, type PracticeEntry } from './PracticeEntry';
import { CardPreview } from './CardPreview';
import { CardBrowserPane } from './CardBrowserParts';
import { CardSelectButton, deckToolGlass } from './CardListTools';
import type { SelectionScope } from '../../../shared/ui/BulkSelectionControls';
import { CardScreen, CardScreenBar, type CardControls } from './CardScreen';
import { InlineCardDelete } from './InlineCardDelete';
import { CardListEmptyState, DeckCardList, DeckCardsHeader } from './DeckCardList';
import {
  studySideOffsets,
  belowToolbar,
  besideCardSideHeight,
  cardListBesidePanes,
  cardListColumn,
  cardSideBesideStudyPanel,
  cardSideWithoutStudyPanel,
  onePane,
  paneBesideEmptyDeck,
  paneInCardSide,
  studyPanelBesideCardList,
  twoPanes,
} from './cardBrowserLayout';
import { useMeasuredHeight } from './useMeasuredHeight';
import { studySideMarker, useHeightBeforeTyping, useStudySidePlacement } from './useStudySidePlacement';
import { DueFilter, type DueFilterProps } from './DueFilter';
import { useDeckGateway } from './DeckProvider';
import {
  DeckHeadingActions,
  DeckListTools,
  DeckStatus,
  DeckStudyPanel,
  DeckToolbar,
  useDeckHeading,
} from './DeckToolbar';
import { DeckWriteProblem } from './DeckWriteProblem';
import { matchesCardSearch, latestCachedCard, updateCachedCards, updateDeckPages, useDeckWrite } from './useDecks';
import { useTwoPanes } from './useTwoPanes';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { deckPath, pasteCardsPath } from '../../../shared/navigation/paths';
import { useDeckSessionRecovery } from './useDeckSessionRecovery';
import { routeState } from '../../../shared/navigation/routeState';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import {
  destructiveGlassOutlineButton,
  neutralGlassSurface,
  pillPaddingY,
  secondaryButton,
} from '../../../shared/ui/buttonStyles';
import { LibraryBackLink } from '../../../shared/ui/NavigationLink';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { WhenSlow } from '../../../shared/ui/WhenSlow';

const CardForm = lazy(() => import('./CardForm').then(({ CardForm }) => ({ default: CardForm })));
const DeckSettings = lazy(() => import('./DeckSettings').then(({ DeckSettings }) => ({ default: DeckSettings })));
const CreateDeckSteps = lazy(() =>
  import('./CreateDeckSteps').then(({ CreateDeckSteps }) => ({ default: CreateDeckSteps })),
);

const PHONE_VIEWPORT = '(width < 40rem)';

function subscribeToPhoneViewport(onChange: () => void) {
  const query = window.matchMedia?.(PHONE_VIEWPORT);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

function isPhoneViewport() {
  return window.matchMedia?.(PHONE_VIEWPORT).matches ?? false;
}

/**
 * At most one card form is open: a new card or one card's edit. Its text and save live here, so they survive moving
 * between the phone screen and the side pane. A save can answer after its form closed and another opened, so each
 * opening has its own id and a save finishes only the form that sent it.
 */
type CardFormState =
  | { kind: 'add'; draft: CardDraft; requestId: string }
  | { kind: 'edit'; card: DeckCard; draft: CardDraft; openingId: string }
  | null;
type EditForm = Extract<CardFormState, { kind: 'edit' }>;
type FocusTarget = 'add' | 'edit' | 'results' | 'settings' | 'settingsHeading' | 'study' | { row: string };

const newCardForm = () => ({ kind: 'add' as const, draft: draftOf(), requestId: randomUuid() });
const editCardForm = (card: DeckCard): EditForm => ({
  kind: 'edit',
  card,
  draft: draftOf(card),
  openingId: randomUuid(),
});

const firstCardForm = (deck: Deck, term: string, justCreated: boolean): CardFormState =>
  justCreated && deck.cardCount === 0 && !deck.archived && !term ? newCardForm() : null;

type DeckContentProps = {
  username: string;
  justCreated: boolean;
  arrivalNotice: string | null;
  deck: Deck;
  progress: DeckProgress;
  dueCardIds: string[];
  refreshing: boolean;
  dueOnly: boolean;
  filter?: DueFilterProps;
  unavailable: boolean;
  practiceSuggestions: readonly PracticeSuggestion[] | undefined;
  items: DeckCard[] | undefined;
  view: string;
  term: string;
  onSearch: (value: string) => void;
  onClearSearch: () => void;
  searchesLoadedCards: boolean;
  feedback: ReactNode;
  pagination: ReactNode;
  moreCards: ReactNode;
};

export function DeckContent({
  username,
  justCreated,
  arrivalNotice,
  deck,
  progress,
  dueCardIds,
  refreshing,
  dueOnly,
  filter,
  unavailable,
  practiceSuggestions,
  items,
  view,
  term,
  onSearch,
  onClearSearch,
  searchesLoadedCards,
  feedback,
  pagination,
  moreCards,
}: Readonly<DeckContentProps>) {
  const addWrite = useDeckWrite({ username });
  const editWrite = useDeckWrite({ username });
  const deleteWrite = useDeckWrite({ username });
  const dismissCardUndo = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => dismissCardUndo.current?.(), []);
  const archiveWrite = useDeckWrite({ username });
  const gateway = useDeckGateway();
  const client = useQueryClient();
  const guard = useDeckDraftGuard();
  const requestFocus = useContext(FocusRequestContext);
  const location = useLocation();
  const navigate = useNavigate();
  const { returnTo, redirect } = useDeckSessionRecovery();
  const [panes, wide, panesMeasured] = useTwoPanes();
  const phoneViewport = useSyncExternalStore(subscribeToPhoneViewport, isPhoneViewport);
  const [openedRightAfterCreate] = useState(justCreated);
  const [notice, setNotice] = useState(arrivalNotice);
  const [form, setForm] = useState<CardFormState>(() => firstCardForm(deck, term, openedRightAfterCreate));
  const [cardsAdded, setCardsAdded] = useState(0);
  const [settingsTitle, setSettingsTitle] = useState<string | null>(null);
  const settingsOpen = settingsTitle !== null;
  const [titleDraft, setTitleDraft] = useState(deck.title);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cardActions, setCardActions] = useState<{
    opening: CardActionOpening;
    cards: DeckCard[];
    scope?: SelectionScope;
    matchingOnly: boolean;
  } | null>(null);
  const [sheetCard, setSheetCard] = useState<DeckCard | null>(null);
  const practice = useDeckPractice({
    username,
    deck,
    view,
    suggestions: practiceSuggestions,
    available: deck.cardCount > 0 && !unavailable,
    // On a landscape tablet the practice row left the card form below the pinned study panel too little room.
    entryHidden: wide && form !== null,
    onOpen: () => setCardActions(null),
    onClose: returnFocusTo,
  });
  const [lastView, setLastView] = useState(view);
  const [firstCardFormOpensOnEntry] = useState(() => firstCardForm(deck, term, openedRightAfterCreate) !== null);
  const settingsId = useId();
  const addButton = useRef<HTMLButtonElement>(null);
  const startLink = useRef<HTMLAnchorElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const settingsHeading = useRef<HTMLHeadingElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const cardActionFocusFrame = useRef<number | undefined>(undefined);
  const cancelCardActionFocus = useCallback(() => {
    if (cardActionFocusFrame.current !== undefined) cancelAnimationFrame(cardActionFocusFrame.current);
    cardActionFocusFrame.current = undefined;
  }, []);
  useEffect(() => cancelCardActionFocus, [cancelCardActionFocus]);
  const setSettingsHeading = useCallback(
    (element: HTMLHeadingElement | null) => {
      settingsHeading.current = element;
      if (element && pendingFocus.current === 'settingsHeading') {
        pendingFocus.current = null;
        requestFocus(element);
      }
    },
    [requestFocus],
  );
  const openForm = useRef<CardFormState>(form);
  const { listed, editing, cards, selected, firstCard, showDeckTools, pasteInEditor, phoneActions } = deckView({
    deck,
    unavailable,
    items,
    form,
    selectedId,
    settingsOpen,
    wide,
    phoneViewport,
  });
  const showEmptyDeck =
    wide && showDeckTools && !form && deck.cardCount === 0 && items?.length === 0 && !term && !dueOnly && !pagination;
  useDeckNotice(notice);

  useLayoutEffect(() => {
    openForm.current = form;
  });

  useEffect(() => {
    if (deleteWrite.state.status === 'failed' && deleteWrite.state.reason === 'signed-out') {
      redirect(returnTo);
    }
  }, [deleteWrite.state, redirect, returnTo]);

  // Back, Forward and reload must not open the first card again, so the page keeps the flag and the entry drops it.
  useEffect(() => {
    if (routeState(location).createdDeck) {
      void navigate(location, { replace: true, state: { ...routeState(location), createdDeck: undefined } });
    }
  }, [location, navigate]);

  if (lastView !== view) {
    setLastView(view);
    setCardActions(null);
    setForm(null);
    setCardsAdded(0);
    setSettingsTitle(null);
    setNotice(null);
    setSelectedId(null);
    setSheetCard(null);
    practice.reset();
  }
  // A phone turned sideways can make room for the side pane; the open card moves there.
  if (wide && sheetCard) {
    setSelectedId(sheetCard.id);
    setSheetCard(null);
  }

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (target === 'study' && (archiveWrite.saving || refreshing || deck.archived)) return;
    if (target === 'settingsHeading' && !settingsHeading.current) return;
    pendingFocus.current = null;
    if (target) {
      requestFocus(
        focusElement(target, {
          add: addButton,
          edit: editButton,
          results,
          settings: settingsButton,
          settingsHeading,
          study: startLink.current ? startLink : addButton,
        }),
      );
    }
  });

  const updateDraft = useCallback((draft: CardDraft) => setForm((current) => current && { ...current, draft }), []);

  function stillOpen(opening: string) {
    const current = openForm.current;
    return (current?.kind === 'add' ? current.requestId : current?.openingId) === opening;
  }

  /**
   * Replaces what the side pane or phone screen shows (a card form or Deck settings), asking first when it
   * has unsaved text. Only one of them is open at a time.
   */
  function replaceForm(next: () => void) {
    const run = () => {
      setForm(null);
      setSettingsTitle(null);
      next();
    };
    if (guard.hasDrafts()) guard.confirm(run);
    else run();
  }

  function openSettings() {
    replaceForm(() => {
      setNotice(null);
      setTitleDraft(deck.title);
      setSettingsTitle(deck.title);
      pendingFocus.current = 'settingsHeading';
    });
  }

  function closeSettings() {
    replaceForm(() => {
      pendingFocus.current = 'settings';
    });
  }

  function settingsChanged(message: string, focusAfter: FocusTarget | null = 'settings') {
    setSettingsTitle(null);
    setNotice(message);
    pendingFocus.current = focusAfter;
  }

  function resume() {
    const save = () => void setArchived(false, 'study');
    if (guard.hasDrafts()) guard.confirm(save);
    else save();
  }

  function setArchived(archived: boolean, focusAfter: FocusTarget | null = 'settings') {
    return archiveWrite.run(
      () => gateway.setArchived(deck.id, archived),
      async () => {
        const pages = { queryKey: deckKeys.cardPages(username, deck.id) };
        const list = { queryKey: deckKeys.list(username) };
        await Promise.all([client.cancelQueries(pages), client.cancelQueries(list)]);
        updateDeckPages(client, pages.queryKey, (page) => ({ ...page, deck: { ...page.deck, archived } }));
        client.setQueryData<DeckList>(
          list.queryKey,
          (previous) =>
            previous && {
              ...previous,
              items: previous.items?.map((item) => (item.id === deck.id ? { ...item, archived } : item)),
            },
        );
        settingsChanged(archived ? 'Deck paused.' : 'Deck resumed.', focusAfter);
      },
    );
  }

  function openCard(card: DeckCard) {
    if (!wide) {
      setNotice(null);
      setSheetCard(card);
    } else if (editing?.id !== card.id) replaceForm(() => setSelectedId(card.id));
  }

  function startAdd() {
    if (form?.kind === 'add') return;
    replaceForm(() => {
      setNotice(null);
      addWrite.clearProblem();
      setForm(newCardForm());
    });
  }

  function startEdit(card: DeckCard) {
    if (editing?.id === card.id) return;
    replaceForm(() => {
      setNotice(null);
      setSelectedId(card.id);
      editWrite.clearProblem();
      setForm(editCardForm(latestCachedCard(client, deckKeys.cardPages(username, deck.id), card)));
    });
  }

  function closeForm(target: FocusTarget) {
    pendingFocus.current = target;
    setForm(null);
  }

  function saveEdit({ card, openingId }: EditForm, draft: CardDraft) {
    void editWrite.run(
      () => gateway.editCard(card.id, draft, card.contentVersion),
      async (edited) => {
        await updateCachedCards(client, deckKeys.cardPages(username, deck.id), card.id, edited);
        setNotice('Card saved.');
        finishEdit(openingId, edited);
      },
      () => stillOpen(openingId),
    );
  }

  function finishEdit(openingId: string, saved?: DeckCard) {
    const current = openForm.current;
    if (current?.kind !== 'edit') return;
    if (current.openingId !== openingId) {
      if (saved?.id === current.card.id && saved.contentVersion > current.card.contentVersion) {
        setForm(editCardForm(saved));
      }
      return;
    }
    const { card } = current;
    if (saved && !matchesCardSearch(saved, term)) {
      const neighbor = cardAfterDeletion(listed, card.id);
      setSelectedId(neighbor);
      setSheetCard(null);
      setNotice('Card saved. It no longer matches your search.');
      closeForm(neighbor ? { row: neighbor } : 'results');
      return;
    }
    if (!items?.some((item) => item.id === card.id)) {
      setSheetCard(null);
      closeForm('results');
    } else if (wide) closeForm('edit');
    // On phones the full-screen card returns from its form to the card, which takes focus there.
    else setForm(null);
  }

  const screenBack: ScreenBack = {
    add: () =>
      replaceForm(() => {
        setCardsAdded(0);
        pendingFocus.current = 'add';
      }),
    edit: () => replaceForm(() => undefined),
    settings: closeSettings,
    card: (card) => {
      cancelCardActionFocus();
      pendingFocus.current = { row: card.id };
      setSheetCard(null);
    },
  };

  function openCardActions(id: string | null, trigger: HTMLElement, detailCard?: DeckCard) {
    const targets = detailCard ? [detailCard] : listed;
    if (!targets.length || addWrite.saving || editWrite.saving || deleteWrite.saving) return;
    replaceForm(() => {
      cancelCardActionFocus();
      prepareCardDeletion();
      if (detailCard) gateway.prepareWrite();
      let scope: SelectionScope | undefined;
      if (pagination) scope = 'loaded';
      else if (dueOnly) scope = 'view';
      setCardActions({
        opening: { id, trigger, confirmDelete: Boolean(detailCard) },
        cards: targets,
        scope,
        matchingOnly: Boolean(term),
      });
    });
  }

  function prepareCardDeletion() {
    dismissCardUndo.current?.();
    setNotice(null);
    deleteWrite.clearProblem();
  }

  function editFromActions(id: string) {
    const card = listed.find((item) => item.id === id);
    if (!card) {
      closeCardActions();
      return;
    }
    setCardActions(null);
    startEdit(card);
  }

  function closeCardActions() {
    const trigger = cardActions?.opening.trigger;
    setCardActions(null);
    returnFocusTo(trigger);
  }

  function returnFocusTo(trigger: HTMLElement | null | undefined) {
    cancelCardActionFocus();
    cardActionFocusFrame.current = requestAnimationFrame(() => {
      cardActionFocusFrame.current = undefined;
      requestFocus(trigger?.isConnected ? trigger : results.current);
    });
  }

  function announceCardDeletion(deletion: CardDeletion | null | undefined, ids: readonly string[]) {
    dismissCardUndo.current?.();
    const recovery = deletion?.restoredCardIds?.length ? { ids, waitForList: false } : undefined;
    dismissCardUndo.current = deletion
      ? showCardDeletionToast(client, gateway, username, deletion, recovery)
      : undefined;
    if (!dismissCardUndo.current) setNotice(ids.length === 1 ? 'Card deleted.' : `${ids.length} cards deleted.`);
  }

  function finishCardDeletion(ids: readonly string[], adjacentCardId: string | null, deletion?: CardDeletion | null) {
    const removed = new Set(ids);
    const remaining = listed.filter((card) => !removed.has(card.id));
    const next = remaining.find((card) => card.id === adjacentCardId) ?? remaining[0];
    pendingFocus.current = next ? { row: next.id } : 'results';
    setSelectedId((current) => (current && !removed.has(current) ? current : (next?.id ?? null)));
    setSheetCard((current) => (current && removed.has(current.id) ? null : current));
    setCardActions(null);
    announceCardDeletion(deletion, ids);
  }

  function deleteCard(
    cardId: string,
    contentVersion: number,
    confirmation: HTMLFormElement,
    closeConfirmation: () => void,
  ) {
    const requestId = randomUuid();
    const session = sessionSnapshot();
    void deleteWrite.run(
      requestDeletion,
      async (deletion) => {
        if (session !== sessionSnapshot()) return;
        if (deletion.restored) {
          if (confirmation.isConnected) closeConfirmation();
          return;
        }
        if (confirmation.isConnected) {
          const neighbor = cardAfterDeletion(listed, cardId);
          if (confirmation.contains(document.activeElement) || document.activeElement === document.body) {
            pendingFocus.current = neighbor ? { row: neighbor } : 'results';
          }
          setSelectedId(neighbor);
        }
        setSheetCard((shown) => (shown?.id === cardId ? null : shown));
        await updateCachedCards(client, deckKeys.cardPages(username, deck.id), cardId);
        if (session === sessionSnapshot()) announceCardDeletion(deletion, [cardId]);
      },
      () => confirmation.isConnected,
    );

    async function requestDeletion() {
      try {
        return await gateway.removeCards(username, deck.id, [{ id: cardId, contentVersion }], requestId);
      } catch (error) {
        if (error instanceof DeckFailure && error.reason === 'unknown' && sessionSnapshot() === session) {
          const receipt = await gateway.cardDeletion(username, deck.id, requestId).catch(() => null);
          if (receipt && sessionSnapshot() === session) return receipt;
        }
        throw error;
      }
    }
  }

  const addForm = form?.kind === 'add' && (
    <DeferredPanel label="Loading card editor…" onCancel={screenBack.add}>
      <CardForm
        prepareWrite={gateway.prepareWrite}
        key={cardsAdded}
        heading="New card"
        added={cardsAdded > 0}
        draft={form.draft}
        writeState={addWrite.state}
        onDraftChange={updateDraft}
        beforeFields={pasteInEditor && <PasteCardsLink deckId={deck.id} />}
        onSave={(draft) => {
          const { requestId } = form;
          void addWrite.run(
            () => gateway.addCard(deck.id, draft, requestId),
            () => {
              if (!stillOpen(requestId)) return;
              setCardsAdded((count) => count + 1);
              setForm(newCardForm());
            },
            () => stillOpen(requestId),
          );
        }}
        onCancel={() => {
          setCardsAdded(0);
          closeForm('add');
        }}
      />
    </DeferredPanel>
  );
  const editForm = form?.kind === 'edit' && (
    <DeferredPanel label="Loading card editor…" onCancel={() => finishEdit(form.openingId)}>
      <CardForm
        prepareWrite={gateway.prepareWrite}
        key={form.openingId}
        heading="Edit card"
        card={form.card}
        draft={form.draft}
        writeState={editWrite.state}
        onDraftChange={updateDraft}
        onSave={(draft) => saveEdit(form, draft)}
        onCancel={() => finishEdit(form.openingId)}
      />
    </DeferredPanel>
  );
  const settings = settingsTitle !== null && (
    <DeferredPanel label="Loading deck settings…">
      <DeckSettings
        deck={deck}
        initialTitle={settingsTitle}
        titleDraft={titleDraft}
        onTitleDraftChange={setTitleDraft}
        headingRef={setSettingsHeading}
        archiveState={archiveWrite.state}
        onArchiveChange={(archived) => setArchived(archived)}
        onChanged={settingsChanged}
        onClose={wide ? closeSettings : undefined}
      />
    </DeferredPanel>
  );
  const cardControls = (card: DeckCard, questionId: string, place: ControlPlace): CardControls => ({
    edit: (
      <EditCardButton
        ref={place === 'pane' ? editButton : undefined}
        questionId={questionId}
        place={place}
        disabled={deleteWrite.saving}
        onEdit={() => startEdit(card)}
      />
    ),
    remove:
      place === 'card' ? (
        <button
          type="button"
          aria-describedby={questionId}
          aria-haspopup="dialog"
          className={`${destructiveGlassOutlineButton} min-w-0 max-sm:px-3`}
          onClick={(event) => openCardActions(card.id, event.currentTarget, card)}
        >
          <Trash2 aria-hidden="true" className="size-4 shrink-0" />
          Delete
        </button>
      ) : (
        <InlineCardDelete
          key={card.id}
          questionId={questionId}
          contentVersion={card.contentVersion}
          compact={place === 'pane'}
          writeState={deleteWrite.state}
          onOpen={prepareCardDeletion}
          onDelete={(confirmation, contentVersion, closeConfirmation) =>
            deleteCard(card.id, contentVersion, confirmation, closeConfirmation)
          }
        />
      ),
  });

  const actionDialog = cardActions && (
    <DeferredCardActions
      username={username}
      deckId={deck.id}
      cards={cardActions.cards}
      scope={cardActions.scope}
      matchingOnly={cardActions.matchingOnly}
      opening={cardActions.opening}
      onClose={closeCardActions}
      onEdit={editFromActions}
      findAdjacentCard={(id) => cardAfterDeletion(listed, id)}
      onRemove={finishCardDeletion}
    />
  );
  const tools = useDeckTools({
    wide,
    phoneActions,
    showDeckTools,
    showEmptyDeck,
    practice: practice.entry,
    actions: {
      deck,
      progress,
      addButton,
      startLink,
      resuming: archiveWrite.saving,
      onAdd: startAdd,
      onResume: resume,
      settings: { id: settingsId, open: settingsOpen, onToggle: settingsOpen ? closeSettings : openSettings },
      settingsButton,
    },
    list: {
      term,
      onSearch,
      onClearSearch,
      searchesLoadedCards,
      onSelectCards: (trigger) => openCardActions(null, trigger),
      selectableCards: listed.length,
      filter,
    },
  });
  const heading = deckHeading(deck, progress, { firstCard, wide, openedRightAfterCreate, unavailable });

  return (
    <WorkspacePage {...heading.header} focusHeading={!firstCardFormOpensOnEntry} {...tools.header}>
      {heading.steps}
      {tools.toolbar}
      {!settingsOpen && <DeckWriteProblem state={archiveWrite.state} />}
      {feedback}
      <DeckCards
        layout={{
          wide,
          phoneActions,
          firstCard,
          panes,
          measured: panesMeasured,
          toolbarBottom: tools.bottom,
          showDeckTools,
        }}
        studyPanel={tools.studyPanel}
        addForm={addForm}
        editForm={editForm}
        emptyActions={
          showEmptyDeck && (
            <EmptyDeckActions deckId={deck.id} addButton={addButton} onAdd={startAdd} stacked={settingsOpen} />
          )
        }
        list={{
          cards,
          dueIds: new Set(dueCardIds),
          emptyState: items?.length === 0 && (
            <CardListEmptyState search={term} paginated={Boolean(pagination)} dueOnly={dueOnly} />
          ),
          onOpen: openCard,
          onActions: openCardActions,
          tools: tools.listTools,
          results,
          filter,
          pagination,
        }}
        moreCards={wide || unavailable ? null : moreCards}
        selected={selected}
        settings={settings}
        settingsId={settingsId}
        settingsHeading={settingsHeading}
        sheetCard={sheetCard && (listed.find((card) => card.id === sheetCard.id) ?? sheetCard)}
        controls={cardControls}
        back={screenBack}
      />
      {actionDialog}
      {practice.dialog}
    </WorkspacePage>
  );
}

type DeckPracticeOptions = Readonly<{
  username: string;
  deck: Deck;
  view: string;
  suggestions: readonly PracticeSuggestion[] | undefined;
  available: boolean;
  entryHidden: boolean;
  onOpen: () => void;
  onClose: (trigger: HTMLElement | null) => void;
}>;

function useDeckPractice({
  username,
  deck,
  view,
  suggestions,
  available,
  entryHidden,
  onOpen,
  onClose,
}: DeckPracticeOptions) {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);
  const suggested = suggestions?.length ?? null;
  const entry: PracticeEntry | undefined =
    available && !entryHidden
      ? {
          suggested,
          onOpen: (opener) => {
            onOpen();
            setTrigger(opener);
          },
        }
      : undefined;
  const dialog = trigger && available && (
    <DeferredFocusPractice
      username={username}
      deck={deck}
      suggestions={suggestions}
      returnTo={view ? `${deckPath(deck.id)}?${view}` : deckPath(deck.id)}
      onClose={() => {
        setTrigger(null);
        onClose(trigger);
      }}
    />
  );
  return { entry, dialog, reset: () => setTrigger(null) };
}

type DeckToolsOptions = {
  wide: boolean;
  phoneActions: boolean;
  showDeckTools: boolean;
  showEmptyDeck: boolean;
  practice?: PracticeEntry;
  actions: ComponentProps<typeof DeckHeadingActions>;
  list: Pick<
    ComponentProps<typeof DeckToolbar>,
    'term' | 'onSearch' | 'onClearSearch' | 'searchesLoadedCards' | 'filter'
  > & {
    selectableCards: number;
    onSelectCards: (trigger: HTMLButtonElement) => void;
  };
};

function useDeckTools({
  wide,
  phoneActions,
  showDeckTools,
  showEmptyDeck,
  practice,
  actions,
  list,
}: Readonly<DeckToolsOptions>) {
  const [toolbarBottom, setToolbarBottom] = useState<number | null>(null);
  const heading = useDeckHeading(wide && showDeckTools, !showEmptyDeck);

  if (!showDeckTools) return { bottom: null };
  if (wide) {
    return {
      bottom: heading.bottom,
      header: {
        ...heading.headerProps,
        headerClassName:
          showEmptyDeck && !actions.settings.open
            ? `${heading.headerProps.headerClassName} empty-deck-heading`
            : heading.headerProps.headerClassName,
        headingAction: showEmptyDeck && <DeckHeadingActions {...actions} onAdd={undefined} />,
      },
      studyPanel: !showEmptyDeck && <DeckStudyPanel {...actions} practice={practice} />,
      listTools: !showEmptyDeck && (
        <DeckListTools
          term={list.term}
          onSearch={list.onSearch}
          onClearSearch={list.onClearSearch}
          searchesLoadedCards={list.searchesLoadedCards}
          filter={list.filter}
        >
          {list.selectableCards > 0 && <CardSelectButton onSelect={list.onSelectCards} compact />}
        </DeckListTools>
      ),
    };
  }
  return {
    bottom: toolbarBottom,
    toolbar: (
      <>
        <DeckToolbar
          {...actions}
          {...list}
          practice={practice}
          phoneActions={phoneActions}
          stickyBottom={toolbarBottom}
          onHeldBottomChange={setToolbarBottom}
        />
        {practice && <PracticeSuggestionRow entry={practice} className="mb-3" />}
        {!phoneActions && (
          <div className="mb-3 grid gap-2">
            <PasteCardsLink deckId={actions.deck.id} />
            {practice && showsPracticeAction(practice) && <PracticeLink entry={practice} />}
          </div>
        )}
      </>
    ),
  };
}

function useDeckNotice(notice: string | null) {
  const reviewNotice = notice === 'Deck paused.' || notice === 'Deck resumed.';
  useToastFeedback(reviewNotice ? 'info' : 'success', notice, {
    detail: notice === 'Deck paused.' ? 'You can resume reviews in deck settings.' : undefined,
    dialog: notice === 'Card saved.' ? 'workspace-sheet' : undefined,
  });
}

function DeferredPanel({
  label,
  children,
  onCancel,
}: Readonly<{ label: string; children: ReactNode; onCancel?: () => void }>) {
  const bar = useContext(CardScreenBar);
  const cancel = onCancel && (
    <button type="button" className={secondaryButton} onClick={onCancel}>
      Cancel
    </button>
  );
  return (
    <Suspense
      fallback={
        <>
          {bar?.slot ? createPortal(cancel, bar.slot) : cancel}
          <WhenSlow>
            <LoadingStatus>{label}</LoadingStatus>
          </WhenSlow>
        </>
      }
    >
      {children}
    </Suspense>
  );
}

const backToLibrary = <LibraryBackLink />;

function deckHeading(
  deck: Deck,
  progress: DeckProgress,
  {
    firstCard,
    wide,
    openedRightAfterCreate,
    unavailable,
  }: {
    firstCard: boolean;
    wide: boolean;
    openedRightAfterCreate: boolean;
    unavailable: boolean;
  },
) {
  const firstCardAfterCreate = openedRightAfterCreate && firstCard;
  return {
    header: {
      className: firstCard && wide ? 'first-card-page' : undefined,
      title: unavailable ? 'Deck' : deck.title,
      aboveTitle: backToLibrary,
      subtitle: firstCardAfterCreate ? undefined : <DeckStatus deck={deck} progress={progress} />,
    },
    steps: firstCardAfterCreate && (
      <Suspense fallback={null}>
        <CreateDeckSteps current={2} />
      </Suspense>
    ),
  };
}

type DeckViewInput = {
  deck: Deck;
  unavailable: boolean;
  items: DeckCard[] | undefined;
  form: CardFormState;
  selectedId: string | null;
  settingsOpen: boolean;
  wide: boolean;
  phoneViewport: boolean;
};

function deckView({ deck, unavailable, items, form, selectedId, settingsOpen, wide, phoneViewport }: DeckViewInput) {
  const listed = items ?? [];
  const editing = form?.kind === 'edit' ? form.card : null;
  // A refreshed page or search can omit the card being edited; keep its row until the form closes.
  const editedRowMissing = editing !== null && !listed.some((card) => card.id === editing.id);
  const cards = editedRowMissing ? [...listed, editing] : listed;
  const selectedCard = editing ?? cards.find((card) => card.id === selectedId) ?? cards[0] ?? null;
  const selected = settingsOpen ? null : selectedCard;
  const adding = form?.kind === 'add';
  const firstCard = adding && deck.cardCount === 0;
  const showDeckTools = !unavailable && !firstCard;
  const phoneActions = phoneViewport && !wide;
  const pasteInEditor = firstCard || (!wide && !phoneActions);
  return { listed, editing, cards, selected, firstCard, showDeckTools, pasteInEditor, phoneActions };
}

type FocusElements = Record<Exclude<FocusTarget, { row: string }>, RefObject<HTMLElement | null>>;

function focusElement(target: FocusTarget, elements: FocusElements) {
  if (typeof target === 'object') return document.querySelector<HTMLElement>(`[data-card-row="${target.row}"]`);
  return elements[target].current;
}

function cardAfterDeletion(cards: DeckCard[], cardId: string) {
  const index = cards.findIndex((card) => card.id === cardId);
  return (cards[index + 1] ?? cards[index - 1])?.id ?? null;
}

function PracticeLink({ entry }: Readonly<{ entry: PracticeEntry }>) {
  return (
    <button
      type="button"
      aria-haspopup="dialog"
      onClick={(event) => entry.onOpen(event.currentTarget)}
      className={`${deckToolGlass} inline-flex min-h-target w-full max-w-full items-center gap-2 px-3 ${pillPaddingY} text-label font-semibold`}
    >
      <Target aria-hidden="true" className="size-5 shrink-0" />
      <span className="min-w-0 flex-1 text-start wrap-anywhere">Focus practice</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
    </button>
  );
}

function PasteCardsLink({ deckId }: Readonly<{ deckId: string }>) {
  return (
    <Link
      to={pasteCardsPath(deckId)}
      className={`${deckToolGlass} inline-flex min-h-target w-full max-w-full items-center gap-2 px-3 ${pillPaddingY} text-label font-semibold`}
    >
      <ClipboardPaste aria-hidden="true" className="size-5 shrink-0" />
      <span className="min-w-0 flex-1 wrap-anywhere">Paste cards</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
    </Link>
  );
}

function EmptyDeckActions({
  deckId,
  addButton,
  onAdd,
  stacked,
}: Readonly<{ deckId: string; addButton: Ref<HTMLButtonElement>; onAdd: () => void; stacked: boolean }>) {
  const id = useId();
  const tile = `${neutralGlassSurface} pressable min-w-0 rounded-card border border-line p-[1.375rem] text-start wrap-anywhere`;
  const label = 'mb-1.5 block text-body font-bold text-accent-strong';
  return (
    <div className={`grid gap-4 ${stacked ? '' : 'grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))]'}`}>
      <button
        ref={addButton}
        type="button"
        onClick={onAdd}
        className={tile}
        aria-labelledby={`${id}-add`}
        aria-describedby={`${id}-write`}
      >
        <span id={`${id}-add`} className={label}>
          Add card
        </span>
        <span id={`${id}-write`} className="text-body text-muted">
          Write one question and answer.
        </span>
      </button>
      <Link
        to={pasteCardsPath(deckId)}
        className={tile}
        aria-labelledby={`${id}-paste`}
        aria-describedby={`${id}-import`}
      >
        <span id={`${id}-paste`} className={label}>
          Paste cards
        </span>
        <span id={`${id}-import`} className="text-body text-muted">
          Import several cards from text.
        </span>
      </Link>
    </div>
  );
}

type DeckCardsProps = {
  moreCards: ReactNode;
  layout: {
    wide: boolean;
    phoneActions: boolean;
    firstCard: boolean;
    measured: boolean;
    panes: (element: HTMLElement | null) => void;
    toolbarBottom: number | null;
    showDeckTools: boolean;
  };
  studyPanel?: ReactNode;
  addForm: ReactNode;
  editForm: ReactNode;
  emptyActions: ReactNode;
  list: {
    cards: DeckCard[];
    dueIds: ReadonlySet<string>;
    emptyState: ReactNode;
    onOpen: (card: DeckCard) => void;
    onActions?: (id: string | null, trigger: HTMLElement) => void;
    tools: ReactNode;
    results: Ref<HTMLElement>;
    filter?: DueFilterProps;
    pagination: ReactNode;
  };
  selected: DeckCard | null;
  settings: ReactNode;
  settingsId: string;
  settingsHeading: RefObject<HTMLHeadingElement | null>;
  sheetCard: DeckCard | null;
  controls: (card: DeckCard, questionId: string, place: ControlPlace) => CardControls;
  back: ScreenBack;
};

function DeckCards({
  layout: { wide, phoneActions, firstCard, measured, panes, toolbarBottom, showDeckTools },
  moreCards,
  studyPanel,
  addForm,
  editForm,
  emptyActions,
  list: { results, ...list },
  selected,
  settings,
  settingsId,
  settingsHeading,
  sheetCard,
  controls,
  back,
}: Readonly<DeckCardsProps>) {
  const [measureStudyPanel, studyPanelHeight, studyPanelSlot] = useMeasuredHeight();
  const [measureCardSide, cardSideHeight, cardSide] = useMeasuredHeight();
  const studySide = useStudySidePlacement(toolbarBottom, studyPanelHeight, studyPanelSlot, cardSide);
  const studySidePinned = studySide.placement !== 'scrollsWithPage';
  const cardSideHeightBeforeTyping = useHeightBeforeTyping(cardSideHeight, studySide.aboveKeyboard !== null);
  // The first card waits for the width check, so a desktop never opens the phone editor before switching.
  if (firstCard && !measured) return <div ref={panes} />;
  if (firstCard && wide) {
    return (
      <div ref={panes} className="mx-auto w-full max-w-3xl">
        <CardEditorPane>{addForm}</CardEditorPane>
      </div>
    );
  }
  const form = addForm || editForm;
  const sticky = toolbarBottom !== null;
  const cardPane = (className: string) => (
    <CardPane className={className} settings={settings} settingsId={settingsId} card={selected} controls={controls} />
  );
  if (emptyActions) {
    return (
      <EmptyDeckCards
        panes={panes}
        results={results}
        settingsOpen={Boolean(settings)}
        toolbarBottom={toolbarBottom}
        pane={wide && cardPane(paneBesideEmptyDeck(sticky))}
      >
        {emptyActions}
      </EmptyDeckCards>
    );
  }
  const headerTools = list.tools ?? (!showDeckTools && list.filter && <DueFilter {...list.filter} />);
  const side = studyPanel
    ? { className: cardSideBesideStudyPanel(studySide.placement), pinned: studySidePinned }
    : { className: cardSideWithoutStudyPanel, pinned: false };
  return (
    <>
      <div ref={panes} className={wide ? twoPanes : onePane} style={belowToolbar(toolbarBottom)}>
        {wide && studyPanel && (
          <div
            ref={measureStudyPanel}
            className={studyPanelBesideCardList(studySidePinned)}
            style={besideCardSideHeight(cardSideHeightBeforeTyping)}
          >
            {studyPanel}
          </div>
        )}
        <div className={wide ? cardListBesidePanes : cardListColumn}>
          <DeckCardsHeader
            tools={headerTools}
            pagination={wide && showDeckTools && list.pagination}
            besideStudyPanel={wide && Boolean(studyPanel)}
          />
          <DeckCardList
            cards={list.cards}
            dueIds={list.dueIds}
            emptyState={list.emptyState}
            wide={wide}
            phoneActions={phoneActions}
            selectedId={selected?.id ?? null}
            onOpen={list.onOpen}
            onActions={wide ? undefined : list.onActions}
            resultsRef={results}
          />
        </div>
        {moreCards}
        {wide && (
          <div
            ref={measureCardSide}
            {...studySideMarker}
            className={side.className}
            style={studySideOffsets(studyPanelHeight, studySide.aboveKeyboard)}
          >
            {form ? <CardEditorPane scrolls={side.pinned}>{form}</CardEditorPane> : cardPane(paneInCardSide)}
          </div>
        )}
      </div>
      {!wide && (
        <PhoneCardScreen
          form={form}
          formLabel={addForm ? 'New card' : 'Edit card'}
          settings={settings}
          settingsId={settingsId}
          settingsHeading={settingsHeading}
          card={sheetCard}
          due={sheetCard !== null && list.dueIds.has(sheetCard.id)}
          controls={controls}
          phoneActions={phoneActions}
          back={back}
        />
      )}
    </>
  );
}

type EmptyDeckCardsProps = {
  panes: (element: HTMLElement | null) => void;
  results: Ref<HTMLElement>;
  settingsOpen: boolean;
  toolbarBottom: number | null;
  pane: ReactNode;
  children: ReactNode;
};

function EmptyDeckCards({
  panes,
  results,
  settingsOpen,
  toolbarBottom,
  pane,
  children,
}: Readonly<EmptyDeckCardsProps>) {
  return (
    <div ref={panes} className={settingsOpen ? twoPanes : 'mt-2'} style={belowToolbar(toolbarBottom)}>
      <section
        ref={results}
        aria-label="Cards"
        tabIndex={-1}
        className={`min-w-0 max-w-3xl outline-none ${settingsOpen ? '' : 'tablet-centered-column'}`}
      >
        {children}
      </section>
      {pane}
    </div>
  );
}

type ControlPlace = 'pane' | 'screen' | 'card';

type PhoneCardScreenProps = {
  form: ReactNode;
  formLabel: string;
  settings: ReactNode;
  settingsId: string;
  settingsHeading: RefObject<HTMLHeadingElement | null>;
  card: DeckCard | null;
  due: boolean;
  controls: (card: DeckCard, questionId: string, place: ControlPlace) => CardControls;
  phoneActions: boolean;
  back: ScreenBack;
};

type ScreenBack = { add: () => void; edit: () => void; settings: () => void; card: (card: DeckCard) => void };

function PhoneCardScreen({
  form,
  formLabel,
  settings,
  settingsId,
  settingsHeading,
  card,
  due,
  controls,
  phoneActions,
  back,
}: Readonly<PhoneCardScreenProps>) {
  const questionId = useId();
  const question = useRef<HTMLHeadingElement>(null);
  if (settings) {
    return (
      <CardScreen
        label="Deck settings"
        backLabel="Cards"
        onBack={back.settings}
        view="settings"
        focusTarget={settingsHeading}
      >
        <div id={settingsId} className="rounded-card pearl-card p-5">
          {settings}
        </div>
      </CardScreen>
    );
  }
  if (form) {
    return (
      <CardScreen
        label={formLabel}
        backLabel={card ? 'Card' : 'Cards'}
        onBack={formLabel === 'New card' ? back.add : back.edit}
        formActionsInBar
        view={formLabel}
      >
        {form}
      </CardScreen>
    );
  }
  if (!card) return null;
  const { edit, remove } = controls(card, questionId, phoneActions ? 'card' : 'screen');
  return (
    <CardScreen
      label={card.question}
      backLabel="Cards"
      onBack={() => back.card(card)}
      topAction={phoneActions ? undefined : edit}
      view={`card-${card.id}`}
      focusTarget={question}
    >
      <div className="rounded-card pearl-card p-5">
        <CardPreview card={card} questionId={questionId} due={due} questionRef={question} />
        {phoneActions ? (
          <fieldset className="mt-4 min-w-0 border-t border-line pt-4">
            <legend className="sr-only">Card actions</legend>
            <div className="grid grid-cols-[repeat(auto-fit,minmax(min(7rem,100%),1fr))] gap-3">
              {remove}
              {edit}
            </div>
          </fieldset>
        ) : (
          <div className="mt-5 border-t border-line pt-4">{remove}</div>
        )}
      </div>
    </CardScreen>
  );
}

type CardPaneProps = {
  className: string;
  settings: ReactNode;
  settingsId: string;
  card: DeckCard | null;
  controls: (card: DeckCard, questionId: string, place: ControlPlace) => CardControls;
};

function CardPane({ className, settings, settingsId, card, controls }: Readonly<CardPaneProps>) {
  const questionId = useId();
  if (settings) {
    return (
      <CardBrowserPane id={settingsId} label="Deck settings" className={className}>
        {settings}
      </CardBrowserPane>
    );
  }
  if (!card) return null;
  const { edit, remove } = controls(card, questionId, 'pane');
  return (
    <CardBrowserPane label="Selected card" className={className}>
      <CardPreview card={card} questionId={questionId} />
      <div className="mt-5 flex flex-wrap justify-end gap-3 border-t border-line pt-4">
        {remove}
        {edit}
      </div>
    </CardBrowserPane>
  );
}

function CardEditorPane({ scrolls = false, children }: Readonly<{ scrolls?: boolean; children: ReactNode }>) {
  const pane = useRef<HTMLDivElement>(null);
  useTouchFieldVisibility(pane, scrolls ? 'pinnedPane' : 'pane');
  const layout = scrolls ? `${paneInCardSide} touch-field-pane` : 'min-w-0 touch-field-form';
  return (
    <div ref={pane} className={`${layout} -m-1 scroll-pt-24 p-1`}>
      {children}
    </div>
  );
}

const editButtonStyle: Record<ControlPlace, string> = {
  pane: `${secondaryButton} max-w-full text-label wrap-anywhere`,
  screen: `pressable ${neutralGlassSurface} inline-flex min-h-target items-center gap-1.5 rounded-full px-4 ${pillPaddingY} text-label font-bold text-ink`,
  card: `${secondaryButton} min-w-0 text-label wrap-anywhere max-sm:px-3`,
};

type EditCardButtonProps = {
  ref?: Ref<HTMLButtonElement>;
  questionId: string;
  place: ControlPlace;
  disabled: boolean;
  onEdit: () => void;
};

function EditCardButton({ ref, questionId, place, disabled, onEdit }: Readonly<EditCardButtonProps>) {
  return (
    <button
      ref={ref}
      type="button"
      aria-describedby={questionId}
      className={`${editButtonStyle[place]} disabled:cursor-wait disabled:opacity-60`}
      disabled={disabled}
      onClick={onEdit}
    >
      <Pencil aria-hidden="true" className="size-[1.125em] shrink-0" />
      Edit card
    </button>
  );
}
