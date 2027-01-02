import { randomUuid } from '../../../shared/randomUuid';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { ChevronRight, ClipboardPaste, Layers, MessageSquareText, Pencil, Plus } from 'lucide-react';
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
  type DeckProgress,
  type PracticeSuggestion,
} from '../application/decks';
import type { LinkSign } from '../application/sharedDeck';
import { draftOf } from './cardDraft';
import { hasHeldACard, rememberCardHold } from './cardHoldMemory';
import { DeferredCardActions, preloadCardActions } from './DeferredCardActions';
import { DeferredFocusPractice } from './DeferredFocusPractice';
import { useShareDeck } from './DeferredShareDeck';
import { PracticeSuggestionRow, type PracticeEntry } from './PracticeEntry';
import { CardPreview } from './CardPreview';
import { CardBrowserPane, SettingsPaneHeading } from './CardBrowserParts';
import { CardSelectButton } from './CardListTools';
import { CardScreen, CardScreenBar, type CardControls } from './CardScreen';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { InlineCardDelete } from './InlineCardDelete';
import {
  CardListEmptyState,
  DeckCardList,
  DeckCardsHeader,
  cardGroups,
  type CardGroups,
  type CardHold,
} from './DeckCardList';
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
import { useDeckGateway } from './DeckProvider';
import {
  DeckListTools,
  DeckStatus,
  DeckStudyPanel,
  DeckTitleButton,
  DeckToolbar,
  useDeckHeading,
  type DeckSettingsControl,
} from './DeckToolbar';
import { DeckWriteProblem } from './DeckWriteProblem';
import {
  matchesCardSearch,
  latestCachedCard,
  showFirstCard,
  updateCachedCards,
  updateCachedDeck,
  useDeckWrite,
} from './useDecks';
import { useActionLongPress } from './useActionLongPress';
import { useTwoPanes } from './useTwoPanes';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { deckPath, pasteCardsPath, RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';
import { useDeckSessionRecovery } from './useDeckSessionRecovery';
import { OPENED_FOR_AI_CHAT, routeState } from '../../../shared/navigation/routeState';
import { AI_CHAT_HELPER_TITLE, AiChatHelperLink } from './AiChatHelperLink';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { secondaryButton, accentSecondaryButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { LibraryBackLink } from '../../../shared/ui/NavigationLink';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { WhenSlow } from '../../../shared/ui/WhenSlow';

const CardForm = lazy(() => import('./CardForm').then(({ CardForm }) => ({ default: CardForm })));
const loadDeckSettings = () => import('./DeckSettings');
const DeckSettings = lazy(() => loadDeckSettings().then(({ DeckSettings }) => ({ default: DeckSettings })));
const CreateDeckSteps = lazy(() =>
  import('./CreateDeckSteps').then(({ CreateDeckSteps }) => ({ default: CreateDeckSteps })),
);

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
type FocusTarget = 'add' | 'edit' | 'results' | 'settings' | 'settingsName' | 'study' | { row: string };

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
  linkSign: LinkSign;
  dueCardIds: string[];
  refreshing: boolean;
  unavailable: boolean;
  practiceSuggestions: readonly PracticeSuggestion[] | undefined;
  items: DeckCard[] | undefined;
  view: string;
  after: string | undefined;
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
  linkSign,
  dueCardIds,
  refreshing,
  unavailable,
  practiceSuggestions,
  items,
  view,
  after,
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
  const [openedRightAfterCreate] = useState(justCreated);
  const [notice, setNotice] = useState(arrivalNotice);
  const [form, setForm] = useState<CardFormState>(() => firstCardForm(deck, term, openedRightAfterCreate));
  const [cardsAdded, setCardsAdded] = useState(0);
  const [settingsTitle, setSettingsTitle] = useState<string | null>(null);
  const settingsOpen = settingsTitle !== null;
  const [titleDraft, setTitleDraft] = useState(deck.title);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cardActions, setCardActions] = useState<{ card: DeckCard | null; trigger: HTMLElement } | null>(null);
  const [holdLearned, setHoldLearned] = useState(() => hasHeldACard(username));
  const [sheetCard, setSheetCard] = useState<DeckCard | null>(null);
  const hasCards = deck.cardCount > 0 && !unavailable;
  const practice = useDeckPractice({
    username,
    deck,
    view,
    suggestions: practiceSuggestions,
    available: hasCards,
    // On a landscape tablet the practice row left the card form below the pinned study panel too little room.
    entryHidden: wide && form !== null,
    onOpen: () => setCardActions(null),
    onClose: returnFocusTo,
  });
  const sharing = useShareDeck({
    username,
    deck,
    linkSign,
    wide,
    available: !unavailable,
    onOpen: () => {
      setCardActions(null);
      setNotice(null);
    },
    onClose: returnFocusTo,
    onTurnedOff: () => setNotice('Link turned off.'),
  });
  const [lastView, setLastView] = useState(view);
  const [firstCardFormOpensOnEntry] = useState(() => firstCardForm(deck, term, openedRightAfterCreate) !== null);
  const settingsId = useId();
  const settingsHeadingId = `${settingsId}-title`;
  const addButton = useRef<HTMLButtonElement>(null);
  const startLink = useRef<HTMLAnchorElement>(null);
  const editButton = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLElement>(null);
  const settingsButton = useRef<HTMLButtonElement>(null);
  const settingsOpener = useRef<HTMLElement | null>(null);
  const settingsName = useRef<HTMLInputElement>(null);
  const pendingFocus = useRef<FocusTarget | null>(null);
  const cardActionFocusFrame = useRef<number | undefined>(undefined);
  const cancelCardActionFocus = useCallback(() => {
    if (cardActionFocusFrame.current !== undefined) cancelAnimationFrame(cardActionFocusFrame.current);
    cardActionFocusFrame.current = undefined;
  }, []);
  useEffect(() => cancelCardActionFocus, [cancelCardActionFocus]);
  const setSettingsHeading = useCallback(
    (element: HTMLHeadingElement | null) => {
      // Turning a phone or tablet moves open settings between the sheet and the side pane, which removes the control
      // that had focus. The closing sheet can hand focus back to the name that opened it.
      const focused = document.activeElement;
      const focusLost = focused === document.body || focused === settingsOpener.current;
      if (element && focusLost && pendingFocus.current !== 'settingsName') requestFocus(element);
    },
    [requestFocus],
  );
  const setSettingsName = useCallback(
    (element: HTMLInputElement | null) => {
      settingsName.current = element;
      if (!element || pendingFocus.current !== 'settingsName') return;
      // A sheet focuses its Close button as it opens, so the effect below focuses the name after that.
      if (element.closest('dialog:not([open])')) return;
      pendingFocus.current = null;
      focusAtEnd(element, requestFocus);
    },
    [requestFocus],
  );
  const removedResults = useRef<{ element: HTMLElement; wasFocused: boolean }>(null);
  const setResults = useCallback((element: HTMLElement | null) => {
    if (!element && results.current) {
      removedResults.current = { element: results.current, wasFocused: document.activeElement === results.current };
    }
    results.current = element;
  }, []);
  const openForm = useRef<CardFormState>(form);
  const { listed, editing, cards, selected, firstCard, showDeckTools, hasNoCards, deckIsEmpty } = deckView({
    deck,
    term,
    pagination,
    unavailable,
    items,
    form,
    selectedId,
    settingsOpen,
  });
  const showEmptyDeck = wide && deckIsEmpty;
  const emptyDeck = <EmptyDeck deckId={deck.id} addButton={addButton} onAdd={startAdd} />;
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
    sharing.reset();
  }
  // A phone turned sideways can make room for the side pane; the open card moves there.
  if (wide && sheetCard) {
    setSelectedId(sheetCard.id);
    setSheetCard(null);
  }

  // On a tablet or laptop, the empty deck card replaces the list, and focus on the list would be lost with it.
  useLayoutEffect(() => {
    const removed = removedResults.current;
    removedResults.current = null;
    if (removed && results.current && document.activeElement === document.body) {
      requestFocus(results.current, removed.wasFocused ? undefined : removed.element);
    }
  });

  useLayoutEffect(() => {
    const target = pendingFocus.current;
    if (target === 'study' && (archiveWrite.saving || refreshing || deck.archived)) return;
    if (target === 'settingsName' && !settingsName.current) return;
    pendingFocus.current = null;
    if (target === 'settingsName' && settingsName.current) {
      focusAtEnd(settingsName.current, requestFocus);
    } else if (target === 'settings' && settingsOpener.current?.isConnected) {
      returnFocusInPlace(settingsOpener.current, requestFocus);
    } else if (target) {
      requestFocus(
        focusElement(target, {
          add: addButton,
          edit: editButton,
          results,
          settings: settingsButton,
          settingsName,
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

  function openSettings(opener: HTMLElement) {
    replaceForm(() => {
      settingsOpener.current = opener;
      setNotice(null);
      setTitleDraft(deck.title);
      setSettingsTitle(deck.title);
      pendingFocus.current = 'settingsName';
    });
  }

  function returnToSettingsName() {
    if (settingsName.current) focusAtEnd(settingsName.current, requestFocus);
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
        await updateCachedDeck(client, username, deck.id, { archived });
        if (focusAfter !== 'settings') settingsChanged(archived ? 'Deck paused.' : 'Deck resumed.', focusAfter);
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
    else returnFromPhoneEdit(card.id);
  }

  /** The card opened before its form takes focus when it returns. A form opened from the card's menu returns to the list. */
  function returnFromPhoneEdit(cardId: string) {
    if (sheetCard) setForm(null);
    else closeForm({ row: cardId });
  }

  const screenBack: ScreenBack = {
    add: () =>
      replaceForm(() => {
        setCardsAdded(0);
        pendingFocus.current = 'add';
      }),
    edit: () =>
      replaceForm(() => {
        if (editing && !sheetCard) pendingFocus.current = { row: editing.id };
      }),
    settings: closeSettings,
    card: (card) => {
      cancelCardActionFocus();
      pendingFocus.current = { row: card.id };
      setSheetCard(null);
    },
  };

  function openCardActions(card: DeckCard | null, trigger: HTMLElement) {
    if (!listed.length || addWrite.saving || editWrite.saving || deleteWrite.saving) return;
    replaceForm(() => {
      cancelCardActionFocus();
      prepareCardDeletion();
      setCardActions({ card, trigger });
      if (card) rememberCardHold(username);
    });
  }

  function openHeldCard(cardId: string, row: HTMLElement) {
    const card = listed.find(({ id }) => id === cardId);
    if (card) openCardActions(card, row);
  }

  function hideCardActions() {
    setCardActions(null);
    if (cardActions?.card) setHoldLearned(true);
  }

  function prepareCardDeletion() {
    dismissCardUndo.current?.();
    setNotice(null);
    deleteWrite.clearProblem();
  }

  function closeCardActions() {
    const trigger = cardActions?.trigger;
    hideCardActions();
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
      ? showCardDeletionToast(client, gateway, username, deletion, () => void navigate(RECENTLY_DELETED_PATH), recovery)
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
    hideCardActions();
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
        beforeFields={
          firstCard && (
            <>
              <AiChatHelperLink deckId={deck.id} />
              <PasteCardsLink deckId={deck.id} />
            </>
          )
        }
        onSave={(draft) => {
          const { requestId } = form;
          void addWrite.run(
            () => gateway.addCard(deck.id, draft, requestId),
            async (added) => {
              await showFirstCard(client, deckKeys.cardPages(username, deck.id), added);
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
    <DeferredPanel
      label="Loading deck settings…"
      heading={
        !wide && (
          <SettingsPaneHeading
            id={settingsHeadingId}
            title="Deck settings"
            closeLabel="Close deck settings"
            onClose={closeSettings}
            inSheet
          />
        )
      }
    >
      <DeckSettings
        headingId={settingsHeadingId}
        deck={deck}
        initialTitle={settingsTitle}
        titleDraft={titleDraft}
        onTitleDraftChange={setTitleDraft}
        headingRef={setSettingsHeading}
        nameRef={setSettingsName}
        archiveState={archiveWrite.state}
        onArchiveChange={(archived) => setArchived(archived)}
        onChanged={settingsChanged}
        onClose={closeSettings}
        inSheet={!wide}
      />
    </DeferredPanel>
  );
  const cardControls = (card: DeckCard, questionId: string, place: ControlPlace): CardControls => ({
    edit: (
      <EditCardButton
        ref={place === 'pane' ? editButton : undefined}
        questionId={questionId}
        place={place}
        saving={deleteWrite.saving}
        onEdit={() => startEdit(card)}
      />
    ),
    remove: (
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
      cardCount={deck.cardCount}
      shownCards={{ after, search: term }}
      opening={cardActions}
      onClose={closeCardActions}
      findAdjacentCard={(id) => cardAfterDeletion(listed, id)}
      onEdit={(card) => {
        hideCardActions();
        startEdit(card);
      }}
      onRemove={finishCardDeletion}
    />
  );
  const settingsControl: DeckSettingsControl = {
    id: settingsId,
    open: settingsOpen,
    // A double click on the name must not close what its first click opened.
    onPress: settingsOpen ? returnToSettingsName : openSettings,
    preload: () => void loadDeckSettings(),
  };
  const hold = useActionLongPress(openHeldCard, 'card', {
    opensOnContextMenu: true,
    marksRow: true,
    onHoldStart: () => void preloadCardActions(),
  });
  const tools = useDeckTools({
    wide,
    showDeckTools,
    showEmptyDeck,
    hasNoCards,
    practice: practice.entry,
    shareButton: sharing.button,
    actions: {
      deck,
      progress,
      addButton,
      startLink,
      resuming: archiveWrite.saving,
      onAdd: startAdd,
      onResume: resume,
    },
    settings: settingsControl,
    settingsButton,
    list: {
      term,
      onSearch,
      onClearSearch,
      searchesLoadedCards,
      onSelectCards: (trigger) => openCardActions(null, trigger),
      selectableCards: listed.length,
      pagination,
    },
  });
  const heading = deckHeading(deck, progress, {
    firstCard,
    hasNoCards,
    wide,
    openedRightAfterCreate,
    unavailable,
    titleButton: showDeckTools && (
      <DeckTitleButton title={deck.title} settings={settingsControl} buttonRef={settingsButton} />
    ),
  });

  return (
    <WorkspacePage {...heading.header} focusHeading={!firstCardFormOpensOnEntry} {...tools.header} pinnedHeader>
      {heading.steps}
      {tools.toolbar}
      {!settingsOpen && <DeckWriteProblem state={archiveWrite.state} />}
      {feedback}
      <div className="contents" {...hold}>
        <DeckCards
          layout={{
            wide,
            firstCard,
            panes,
            measured: panesMeasured,
            toolbarBottom: tools.bottom,
            showDeckTools,
          }}
          studyPanel={tools.studyPanel}
          addForm={addForm}
          editForm={editForm}
          emptyActions={showEmptyDeck && emptyDeck}
          list={{
            cards,
            dueIds: new Set(dueCardIds),
            groups: cardGroups(deck, progress, term),
            emptyState: items?.length === 0 && (
              <CardListEmptyState
                search={term}
                paginated={Boolean(pagination)}
                onClearSearch={onClearSearch}
                whenNoCards={deckIsEmpty && emptyDeck}
              />
            ),
            onOpen: openCard,
            hold: { showsTip: !wide, learned: holdLearned },
            tools: tools.listTools,
            results: setResults,
            pagination,
          }}
          moreCards={wide || unavailable ? null : moreCards}
          selected={selected}
          settings={settings}
          settingsId={settingsId}
          settingsHeadingId={settingsHeadingId}
          settingsSaving={archiveWrite.saving}
          sheetCard={sheetCard && (listed.find((card) => card.id === sheetCard.id) ?? sheetCard)}
          controls={cardControls}
          back={screenBack}
        />
        {actionDialog}
      </div>
      {practice.dialog}
      {sharing.dialog}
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
  const dialog = trigger && available && suggestions && (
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
  showDeckTools: boolean;
  showEmptyDeck: boolean;
  hasNoCards: boolean;
  practice?: PracticeEntry;
  shareButton: ReactNode;
  actions: Omit<ComponentProps<typeof DeckStudyPanel>, 'about' | 'practice' | 'settings' | 'settingsButton'>;
  settings: DeckSettingsControl;
  settingsButton: Ref<HTMLButtonElement>;
  list: Pick<ComponentProps<typeof DeckToolbar>, 'term' | 'onSearch' | 'onClearSearch' | 'searchesLoadedCards'> & {
    selectableCards: number;
    onSelectCards: (trigger: HTMLButtonElement) => void;
    pagination: ReactNode;
  };
};

function useDeckTools({
  wide,
  showDeckTools,
  showEmptyDeck,
  hasNoCards,
  practice,
  shareButton,
  actions,
  settings,
  settingsButton,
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
        headingAction: shareButton,
      },
      studyPanel: !showEmptyDeck && <DeckStudyPanel {...actions} practice={practice} />,
      listTools: !showEmptyDeck && (
        <DeckListTools
          term={list.term}
          onSearch={list.onSearch}
          onClearSearch={list.onClearSearch}
          searchesLoadedCards={list.searchesLoadedCards}
          pager={list.pagination}
        >
          {list.selectableCards > 0 && <CardSelectButton onSelect={list.onSelectCards} />}
        </DeckListTools>
      ),
    };
  }
  if (hasNoCards) {
    return { bottom: null, header: { headingAction: shareButton } };
  }
  return {
    bottom: toolbarBottom,
    header: { headingAction: shareButton },
    toolbar: (
      <>
        <DeckToolbar
          {...actions}
          term={list.term}
          onSearch={list.onSearch}
          onClearSearch={list.onClearSearch}
          searchesLoadedCards={list.searchesLoadedCards}
          settings={settings}
          settingsButton={settingsButton}
          practice={practice}
          stickyBottom={toolbarBottom}
          onHeldBottomChange={setToolbarBottom}
        />
        {practice && <PracticeSuggestionRow entry={practice} className="mb-3" />}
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
  heading,
  children,
  onCancel,
}: Readonly<{ label: string; heading?: ReactNode; children: ReactNode; onCancel?: () => void }>) {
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
          {heading}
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
    hasNoCards,
    wide,
    openedRightAfterCreate,
    unavailable,
    titleButton,
  }: {
    firstCard: boolean;
    hasNoCards: boolean;
    wide: boolean;
    openedRightAfterCreate: boolean;
    unavailable: boolean;
    titleButton: ReactNode;
  },
) {
  const firstCardAfterCreate = openedRightAfterCreate && firstCard;
  return {
    header: {
      className: firstCard && wide ? 'first-card-page' : undefined,
      title: unavailable ? 'Deck' : titleButton || deck.title,
      aboveTitle: backToLibrary,
      subtitle: hasNoCards && !deck.archived ? undefined : <DeckStatus deck={deck} progress={progress} />,
    },
    steps: firstCardAfterCreate && (
      <Suspense fallback={null}>
        <CreateDeckSteps current={2} />
      </Suspense>
    ),
  };
}

type DeckViewInput = {
  term: string;
  pagination: ReactNode;
  deck: Deck;
  unavailable: boolean;
  items: DeckCard[] | undefined;
  form: CardFormState;
  selectedId: string | null;
  settingsOpen: boolean;
};

function deckView({ deck, term, pagination, unavailable, items, form, selectedId, settingsOpen }: DeckViewInput) {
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
  const hasNoCards = deck.cardCount === 0 && !term && !pagination && !items?.length;
  const deckIsEmpty = showDeckTools && !form && hasNoCards && items !== undefined;
  return { listed, editing, cards, selected, firstCard, showDeckTools, hasNoCards, deckIsEmpty };
}

function focusAtEnd(field: HTMLInputElement, requestFocus: (target: HTMLElement) => void) {
  field.setSelectionRange(field.value.length, field.value.length);
  requestFocus(field);
  // Browsers show the start of a long name until the first key.
  field.scrollLeft = field.scrollWidth;
}

/** A name that is partly off the screen can still be tapped, and plain focus would scroll the rest of it into view. */
function returnFocusInPlace(opener: HTMLElement, requestFocus: (target: HTMLElement) => void) {
  const { top, bottom } = opener.getBoundingClientRect();
  if (bottom > 0 && top < window.innerHeight) opener.focus({ preventScroll: true });
  // A page paused for the account check refuses focus, and requestFocus keeps the request until the check ends.
  if (document.activeElement !== opener) requestFocus(opener);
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

function PasteCardsLink({ deckId }: Readonly<{ deckId: string }>) {
  return (
    <Link to={pasteCardsPath(deckId)} className={`${accentSecondaryButton} w-full max-w-full px-4! text-start`}>
      <ClipboardPaste aria-hidden="true" className="size-5 shrink-0" />
      <span className="min-w-0 flex-1 wrap-anywhere">Paste cards</span>
      <ChevronRight aria-hidden="true" className="size-4 shrink-0" />
    </Link>
  );
}

const roomForLongLabel = 'px-2! @min-[18rem]:px-4!';
const iconWhereItFits = 'hidden size-5 shrink-0 @min-[18rem]:block';

function EmptyDeck({
  deckId,
  addButton,
  onAdd,
}: Readonly<{ deckId: string; addButton: Ref<HTMLButtonElement>; onAdd: () => void }>) {
  return (
    <MessageCard
      icon={Layers}
      title="This deck is empty"
      actions={
        <div className="mx-auto grid w-full max-w-80 gap-3">
          <Link
            to={pasteCardsPath(deckId)}
            state={OPENED_FOR_AI_CHAT}
            className={`${indigoGlassButton} ${roomForLongLabel} text-balance`}
          >
            <MessageSquareText aria-hidden="true" className={iconWhereItFits} />
            {AI_CHAT_HELPER_TITLE}
          </Link>
          <button
            ref={addButton}
            type="button"
            onClick={onAdd}
            className={`${accentSecondaryButton} ${roomForLongLabel}`}
          >
            <Plus aria-hidden="true" className={iconWhereItFits} />
            Add card
          </button>
        </div>
      }
    >
      Turn your notes or a topic into cards, or write one yourself.
    </MessageCard>
  );
}

type DeckCardsProps = {
  moreCards: ReactNode;
  layout: {
    wide: boolean;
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
    groups?: CardGroups;
    emptyState: ReactNode;
    onOpen: (card: DeckCard) => void;
    hold: CardHold;
    tools: ReactNode;
    results: Ref<HTMLElement>;
    pagination: ReactNode;
  };
  selected: DeckCard | null;
  settings: ReactNode;
  settingsId: string;
  settingsHeadingId: string;
  settingsSaving: boolean;
  sheetCard: DeckCard | null;
  controls: (card: DeckCard, questionId: string, place: ControlPlace) => CardControls;
  back: ScreenBack;
};

function DeckCards({
  layout: { wide, firstCard, measured, panes, toolbarBottom, showDeckTools },
  moreCards,
  studyPanel,
  addForm,
  editForm,
  emptyActions,
  list: { results, ...list },
  selected,
  settings,
  settingsId,
  settingsHeadingId,
  settingsSaving,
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
      <div ref={panes} className="mx-auto w-full max-w-tablet-page">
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
            tools={list.tools}
            pagination={wide && showDeckTools && !list.tools && list.pagination}
            besideStudyPanel={wide && Boolean(studyPanel)}
          />
          <DeckCardList
            cards={list.cards}
            dueIds={list.dueIds}
            groups={list.groups}
            emptyState={list.emptyState}
            wide={wide}
            selectedId={selected?.id ?? null}
            onOpen={list.onOpen}
            hold={list.hold}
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
          settingsHeadingId={settingsHeadingId}
          settingsSaving={settingsSaving}
          card={sheetCard}
          due={sheetCard !== null && list.dueIds.has(sheetCard.id)}
          controls={controls}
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
        className={`min-w-0 max-w-tablet-page outline-none ${settingsOpen ? '' : 'tablet-centered-column'}`}
      >
        {children}
      </section>
      {pane}
    </div>
  );
}

type ControlPlace = 'pane' | 'screen';

type PhoneCardScreenProps = {
  form: ReactNode;
  formLabel: string;
  settings: ReactNode;
  settingsId: string;
  settingsHeadingId: string;
  settingsSaving: boolean;
  card: DeckCard | null;
  due: boolean;
  controls: (card: DeckCard, questionId: string, place: ControlPlace) => CardControls;
  back: ScreenBack;
};

type ScreenBack = { add: () => void; edit: () => void; settings: () => void; card: (card: DeckCard) => void };

function PhoneCardScreen({
  form,
  formLabel,
  settings,
  settingsId,
  settingsHeadingId,
  settingsSaving,
  card,
  due,
  controls,
  back,
}: Readonly<PhoneCardScreenProps>) {
  const questionId = useId();
  const question = useRef<HTMLHeadingElement>(null);
  if (settings) {
    return (
      <DeckActionModal
        headingId={settingsHeadingId}
        view="settings"
        onBack={back.settings}
        onCloseGesture={back.settings}
        saving={settingsSaving}
      >
        <div id={settingsId} className="dialog-column">
          {settings}
        </div>
      </DeckActionModal>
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
  const { edit, remove } = controls(card, questionId, 'screen');
  return (
    <CardScreen
      label={card.question}
      backLabel="Cards"
      onBack={() => back.card(card)}
      view={`card-${card.id}`}
      focusTarget={question}
    >
      <div className="rounded-card pearl-card p-5">
        <CardPreview card={card} questionId={questionId} due={due} questionRef={question} />
        <fieldset className="mt-4 min-w-0 border-t border-line pt-4">
          <legend className="sr-only">Card actions</legend>
          <div className="card-actions phone-card-actions flex flex-wrap gap-3">
            {remove}
            {edit}
          </div>
        </fieldset>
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
      <div className="card-actions mt-5 flex flex-wrap justify-end gap-3 border-t border-line pt-4">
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
  pane: `${secondaryButton} max-w-full wrap-anywhere`,
  screen: secondaryButton,
};

type EditCardButtonProps = {
  ref?: Ref<HTMLButtonElement>;
  questionId: string;
  place: ControlPlace;
  saving: boolean;
  onEdit: () => void;
};

function EditCardButton({ ref, questionId, place, saving, onEdit }: Readonly<EditCardButtonProps>) {
  return (
    <button
      ref={ref}
      type="button"
      aria-describedby={questionId}
      className={editButtonStyle[place]}
      disabled={saving}
      aria-busy={saving}
      onClick={onEdit}
    >
      <Pencil aria-hidden="true" className="size-5 shrink-0" />
      Edit card
    </button>
  );
}
