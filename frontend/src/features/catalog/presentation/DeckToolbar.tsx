import {
  ArrowRight,
  ChevronLeft,
  CirclePause,
  ClipboardPaste,
  Clock,
  Info,
  PartyPopper,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Target,
} from 'lucide-react';
import {
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
  type RefObject,
} from 'react';
import { Link } from 'react-router';
import type { Deck, DeckProgress } from '../application/decks';
import { DeckSearch } from './DeckSearch';
import { DeckActionMenuHeading, DeckActionModal, deckActionMenuRow } from './DeckActionModal';
import { cardToolButton, deckToolGlass } from './CardListTools';
import { DeckMoreMenu, type DeckSettingsControl } from './DeckMoreMenu';
import { DueFilter, type DueFilterProps } from './DueFilter';
import { PracticeSuggestionRow, practiceButton, showsPracticeAction, type PracticeEntry } from './PracticeEntry';
import { typingInStudySide } from './useStudySidePlacement';
import { LIBRARY_PATH, pasteCardsPath, reviewTopicPath } from '../../../shared/navigation/paths';
import { REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';
import {
  blueAccentButton,
  glassOutlineSurface,
  indigoGlassButton,
  pillPaddingY,
} from '../../../shared/ui/buttonStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { FlashcardsIcon } from '../../../shared/ui/FlashcardsIcon';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { isTextEntryField } from '../../../shared/ui/textEntryField';
import { visibleViewportEdges } from '../../../shared/ui/useSoftwareKeyboard';

let reviewDay: Intl.DateTimeFormat | undefined;

const addCardButton = `${deckToolGlass} inline-flex min-h-target items-center justify-center gap-2 px-5 ${pillPaddingY} text-center text-label font-semibold`;

const deckStatusPill = 'status-pill-compact inline-flex items-center gap-1.5 font-semibold';

type StudyKind = 'resume' | 'review' | 'start' | 'add';

function studyKind(deck: Deck, progress: DeckProgress): StudyKind {
  if (deck.archived) return 'resume';
  if (progress.dueCards > 0) return 'review';
  if (progress.newCards > 0 && progress.newCardsLeftToday !== 0) return 'start';
  return 'add';
}

export function DeckStatus({ deck, progress }: Readonly<{ deck: Deck; progress: DeckProgress }>) {
  if (deck.archived) {
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        <span className={`${deckStatusPill} bg-subtle pl-1.5`}>
          <CirclePause aria-hidden="true" className="size-4 shrink-0" />
          Paused
        </span>
        {cardCountLabel(deck.cardCount)}
      </span>
    );
  }
  if (progress.newCards > 0 && progress.newCardsLeftToday !== undefined) {
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {cardCountLabel(deck.cardCount)} <NewCardsToday left={progress.newCardsLeftToday} />
      </span>
    );
  }
  if (studyKind(deck, progress) === 'add' && progress.nextReviewDate) {
    reviewDay ??= new Intl.DateTimeFormat('en', {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      timeZone: REVIEW_TIME_ZONE,
    });
    const next = reviewDay.format(new Date(`${progress.nextReviewDate}T00:00:00${REVIEW_TIME_ZONE_OFFSET}`));
    return (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {cardCountLabel(deck.cardCount)}
        <span className={`${deckStatusPill} min-w-0 bg-success-soft pl-2 text-success`}>
          <PartyPopper aria-hidden="true" className="size-4 shrink-0" />
          Next review {next}
        </span>
      </span>
    );
  }
  return cardCountLabel(deck.cardCount);
}

function NewCardsToday({ left }: Readonly<{ left: number }>) {
  const Icon = left > 0 ? FlashcardsIcon : Clock;
  const unit = left === 1 ? 'card' : 'cards';
  return (
    <span
      className={`${deckStatusPill} min-w-0 pl-2 ${left > 0 ? 'bg-accent-soft text-accent-strong' : 'bg-subtle text-muted'}`}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {left > 0 ? `${left} new ${unit} left today` : 'New cards tomorrow'}
    </span>
  );
}

type DeckToolbarProps = {
  deck: Deck;
  progress?: DeckProgress;
  term: string;
  onSearch: (value: string) => void;
  onClearSearch: () => void;
  searchesLoadedCards?: boolean;
  addButton?: Ref<HTMLButtonElement>;
  startLink?: Ref<HTMLAnchorElement>;
  resuming?: boolean;
  onAdd?: () => void;
  onResume?: () => void;
  settings?: DeckSettingsControl;
  collectionAction?: ReactNode;
  filter?: DueFilterProps;
  settingsButton?: Ref<HTMLButtonElement>;
  phoneActions?: boolean;
  selectableCards?: number;
  onSelectCards?: (trigger: HTMLButtonElement) => void;
  practice?: PracticeEntry;
  savedSetBack?: string;
  savedReviewer?: boolean;
  stickyBottom: number | null;
  onHeldBottomChange: (bottom: number | null) => void;
};

function DeckSettingsButton({
  settings,
  buttonRef,
}: Readonly<{
  settings: DeckSettingsControl;
  buttonRef?: Ref<HTMLButtonElement>;
}>) {
  return (
    <button
      ref={buttonRef}
      type="button"
      aria-label={settings.label ?? 'Deck settings'}
      title={settings.label ?? 'Deck settings'}
      aria-expanded={settings.open}
      aria-controls={settings.id}
      onClick={settings.onToggle}
      className={cardToolButton}
    >
      <SlidersHorizontal aria-hidden="true" className="size-5" />
    </button>
  );
}

type DeckHeadingActionsProps = Omit<DeckStudyActionProps, 'wide'> & {
  settings: DeckSettingsControl;
  settingsButton: Ref<HTMLButtonElement>;
};

export function DeckHeadingActions({ settings, settingsButton, ...study }: Readonly<DeckHeadingActionsProps>) {
  return (
    <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
      <DeckSettingsButton settings={settings} buttonRef={settingsButton} />
      <DeckStudyAction {...study} wide />
    </div>
  );
}

type DisclosureControl = { id: string; open: boolean; onToggle: () => void };

type DeckStudyPanelProps = Omit<DeckStudyActionProps, 'wide'> & {
  settings: DeckSettingsControl;
  settingsButton: Ref<HTMLButtonElement>;
  about?: DisclosureControl;
  practice?: PracticeEntry;
};

const studyPanelAction = `${glassOutlineSurface} pressable rounded-control text-accent inline-flex min-h-target min-w-0 flex-col items-center justify-center gap-1 px-1 pt-2.5 pb-1.5 text-center text-label font-semibold wrap-anywhere @min-[28.5rem]/study:flex-row @min-[28.5rem]/study:gap-2 @min-[28.5rem]/study:px-4 @min-[28.5rem]/study:pt-[calc(0.5rem-1px)] @min-[28.5rem]/study:pb-[calc(0.5rem+1px)] border`;

export function DeckStudyPanel({
  settings,
  settingsButton,
  about,
  addButton,
  onAdd,
  practice,
  ...study
}: Readonly<DeckStudyPanelProps>) {
  const practiceAction = practice && showsPracticeAction(practice);
  return (
    <div className="deck-study-panel @container/study grid gap-2">
      {/* Practice can appear after the first render, when the suggestions read answers. The wrapper keeps Start mounted
      then, so a learner who already focused or tapped Start keeps it. */}
      <div className={`grid gap-2 empty:hidden ${practiceAction ? 'grid-cols-[minmax(0,1fr)_auto]' : ''}`}>
        <DeckStudyAction {...study} wide />
        {practiceAction && (
          <button
            type="button"
            aria-label="Focus practice"
            aria-haspopup="dialog"
            onClick={(event) => practice.onOpen(event.currentTarget)}
            className={practiceButton}
          >
            <Target aria-hidden="true" className="size-5 shrink-0" />
            Practice
          </button>
        )}
      </div>
      <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,5.5rem),1fr))] gap-2">
        {onAdd && (
          <button ref={addButton} type="button" onClick={onAdd} className={studyPanelAction}>
            <Plus aria-hidden="true" className="size-5 shrink-0" />
            Add card
          </button>
        )}
        {onAdd && (
          <Link to={pasteCardsPath(study.deck.id)} className={studyPanelAction}>
            <ClipboardPaste aria-hidden="true" className="size-5 shrink-0" />
            Paste cards
          </Link>
        )}
        {about && (
          <button
            type="button"
            aria-label="About this reviewer"
            aria-expanded={about.open}
            aria-controls={about.id}
            onClick={about.onToggle}
            className={studyPanelAction}
          >
            <Info aria-hidden="true" className="size-5 shrink-0" />
            About
          </button>
        )}
        <button
          ref={settingsButton}
          type="button"
          aria-label={settings.label ?? 'Deck settings'}
          aria-expanded={settings.open}
          aria-controls={settings.id}
          onClick={settings.onToggle}
          className={studyPanelAction}
        >
          <SlidersHorizontal aria-hidden="true" className="size-5 shrink-0" />
          Settings
        </button>
      </div>
      {practice && <PracticeSuggestionRow entry={practice} />}
    </div>
  );
}

export function DeckListTools({
  term,
  onSearch,
  onClearSearch,
  searchesLoadedCards,
  filter,
  children,
}: Readonly<
  Pick<DeckToolbarProps, 'term' | 'onSearch' | 'onClearSearch' | 'searchesLoadedCards' | 'filter'> & {
    children?: ReactNode;
  }
>) {
  const search = (
    <DeckSearch term={term} onSearch={onSearch} onClear={onClearSearch} searchesLoadedCards={searchesLoadedCards} />
  );
  if (!filter) {
    return (
      <div className="flex min-w-0 flex-1 basis-full items-start gap-2">
        {search}
        {children}
      </div>
    );
  }
  return (
    <div className="grid min-w-0 flex-1 basis-full gap-2">
      {search}
      <div className="flex flex-wrap items-center gap-2">
        <DueFilter {...filter} />
        {children && <div className="ms-auto">{children}</div>}
      </div>
    </div>
  );
}

export function DeckToolbar(props: Readonly<DeckToolbarProps>) {
  const {
    deck,
    progress,
    term,
    onSearch,
    onClearSearch,
    searchesLoadedCards,
    addButton,
    settings,
    settingsButton: settingsRef,
    savedSetBack,
    savedReviewer,
    collectionAction,
    phoneActions,
    onAdd,
    filter,
    stickyBottom,
    onHeldBottomChange,
  } = props;
  const [searching, setSearching] = useState(false);
  const searchButton = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const titleMarker = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const showBackBar = useHeldAtStickyTop(titleMarker, bar, stickyBottom);
  useReportedHeldBottom(bar, onHeldBottomChange);
  const addIsStudyAction = progress !== undefined && studyKind(deck, progress) === 'add';
  const phoneAdd = phoneActions ? onAdd : undefined;
  const oneRow = Boolean(savedReviewer || phoneAdd);
  const moreMenu = oneRow ? moreActionsMenu(props) : null;
  const studyAction = <DeckStudyAction {...props} wide={false} />;
  const settingsButton = settings && <DeckSettingsButton settings={settings} buttonRef={settingsRef} />;
  const searchToggle = (
    <button
      ref={searchButton}
      type="button"
      aria-label="Search cards"
      onClick={() => setSearching(true)}
      className={cardToolButton}
    >
      <Search aria-hidden="true" className="size-5" />
    </button>
  );

  function closeSearch() {
    setSearching(false);
    onClearSearch();
    requestAnimationFrame(() => requestFocus(searchButton.current));
  }

  let tools: ReactNode;
  if (searching || term) {
    tools = (
      <>
        <DeckSearch
          term={term}
          onSearch={onSearch}
          onClear={onClearSearch}
          searchesLoadedCards={searchesLoadedCards}
          focusOnMount={searching}
        />
        {moreMenu}
        <button
          type="button"
          onClick={closeSearch}
          className="pressable min-h-target shrink-0 rounded-full px-2 text-label font-semibold text-accent"
        >
          Cancel
        </button>
      </>
    );
  } else if (oneRow) {
    tools = (
      <OneRowActions
        {...props}
        onAdd={phoneAdd}
        addIsStudyAction={addIsStudyAction}
        searchToggle={searchToggle}
        moreMenu={moreMenu}
        settingsCircle={settingsButton}
        studyAction={studyAction}
      />
    );
  } else {
    tools = (
      <>
        {studyAction}
        {onAdd && !addIsStudyAction && (
          <button ref={addButton} type="button" aria-label="Add card" onClick={onAdd} className={cardToolButton}>
            <Plus aria-hidden="true" className="size-5" />
          </button>
        )}
        {collectionAction}
        {searchToggle}
        {settingsButton}
      </>
    );
  }
  return (
    <>
      <div ref={titleMarker} />
      <div
        ref={bar}
        data-stuck={showBackBar || undefined}
        className={`deck-toolbar z-10 -mx-1 mb-1 flex flex-wrap items-center gap-2 px-1 py-2 data-stuck:bg-page data-stuck:shadow-[0_1px_0_var(--color-line)] ${stickyBottom === null ? '' : 'sticky'}`}
      >
        {showBackBar && <DeckBackBar deck={deck} backTo={savedSetBack ?? LIBRARY_PATH} />}
        {tools}
        {filter && !oneRow && (
          <div className="mb-3 min-w-0 basis-full">
            <DueFilter {...filter} />
          </div>
        )}
      </div>
    </>
  );
}

type OneRowActionsProps = Pick<
  DeckToolbarProps,
  'deck' | 'addButton' | 'onAdd' | 'collectionAction' | 'savedReviewer'
> & {
  addIsStudyAction: boolean;
  searchToggle: ReactNode;
  moreMenu: ReactNode;
  settingsCircle: ReactNode;
  studyAction: ReactNode;
};

function moreActionsMenu({
  deck,
  progress,
  filter,
  selectableCards,
  onSelectCards,
  practice,
  settings,
  settingsButton,
}: Readonly<DeckToolbarProps>) {
  const listOptions = Boolean(filter) || Boolean(onSelectCards && deck.cardCount > 0) || Boolean(practice);
  if (!settings || !listOptions) return null;
  return (
    <DeckMoreMenu
      filter={filter}
      dueCards={progress?.dueCards ?? 0}
      onFocusPractice={practice?.onOpen}
      onSelectCards={selectableCards ? onSelectCards : undefined}
      settings={settings}
      settingsButton={settingsButton}
    />
  );
}

function OneRowActions({
  deck,
  addButton,
  onAdd,
  collectionAction,
  savedReviewer,
  addIsStudyAction,
  searchToggle,
  moreMenu,
  settingsCircle,
  studyAction,
}: Readonly<OneRowActionsProps>) {
  return (
    <>
      {onAdd && !addIsStudyAction && <DeckAddMenu deckId={deck.id} addButton={addButton} onAdd={onAdd} look="circle" />}
      {collectionAction}
      {(savedReviewer || deck.cardCount > 0) && searchToggle}
      {moreMenu ?? settingsCircle}
      {onAdd && addIsStudyAction ? (
        <DeckAddMenu deckId={deck.id} addButton={addButton} onAdd={onAdd} look="fill" />
      ) : (
        studyAction
      )}
    </>
  );
}

const addMenuButton = `${deckToolGlass} inline-flex min-h-target min-w-0 flex-1 items-center justify-center gap-1.5 px-3 ${pillPaddingY} text-center text-label font-semibold wrap-anywhere`;

function DeckAddMenu({
  deckId,
  addButton,
  onAdd,
  look,
}: Readonly<{
  deckId: string;
  addButton?: Ref<HTMLButtonElement>;
  onAdd: () => void;
  look: 'circle' | 'fill';
}>) {
  const headingId = useId();
  const requestFocus = useContext(FocusRequestContext);
  const trigger = useRef<HTMLButtonElement>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  function close() {
    setMenuOpen(false);
    requestAnimationFrame(() => requestFocus(trigger.current));
  }

  return (
    <>
      <div className={`flex min-w-0 max-w-full items-stretch ${look === 'fill' ? 'flex-1' : ''}`}>
        <button
          ref={addButton}
          type="button"
          aria-haspopup="dialog"
          aria-label={look === 'circle' ? 'Add cards' : undefined}
          onClick={(event) => {
            trigger.current = event.currentTarget;
            setMenuOpen(true);
          }}
          className={look === 'circle' ? cardToolButton : addMenuButton}
        >
          <Plus aria-hidden="true" className={`${look === 'circle' ? 'size-5' : 'size-4'} shrink-0`} />
          {look !== 'circle' && 'Add cards'}
        </button>
      </div>
      {menuOpen && (
        <DeckActionModal headingId={headingId} view="menu" onBack={close}>
          <DeckActionMenuHeading layout="addCards" closeLabel="Close add cards" onClose={close}>
            <h2 id={headingId} className="text-body font-bold">
              Add cards
            </h2>
          </DeckActionMenuHeading>
          <div className="grid gap-1">
            <button
              type="button"
              className={deckActionMenuRow.addCards}
              onClick={() => {
                setMenuOpen(false);
                onAdd();
              }}
            >
              <Plus aria-hidden="true" className="size-4 shrink-0" />
              Add card
            </button>
            <Link className={deckActionMenuRow.addCards} to={pasteCardsPath(deckId)}>
              <ClipboardPaste aria-hidden="true" className="size-4 shrink-0" />
              Paste cards
            </Link>
          </div>
        </DeckActionModal>
      )}
    </>
  );
}

function useHeldAtStickyTop(
  watched: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
  stickyBottom: number | null,
) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const target = watched.current;
    const element = bar.current;
    if (!target || !element || stickyBottom === null) return;
    const holdLine = stickyTop(element) + 1;
    const watcher = new IntersectionObserver(() => setHeld(target.getBoundingClientRect().top < holdLine), {
      rootMargin: `${-holdLine}px 0px 0px 0px`,
      threshold: 1,
    });
    watcher.observe(target);
    return () => watcher.disconnect();
  }, [watched, bar, stickyBottom]);
  return stickyBottom !== null && held;
}

export function useDeckHeading(enabled: boolean, withCardTools: boolean) {
  const headerRef = useRef<HTMLDivElement>(null);
  const [bottom, setBottom] = useState<number | null>(null);
  useReportedHeldBottom(headerRef, setBottom, { enabled, holdWhileTyping: true });
  const pinned = useHeldAtStickyTop(headerRef, headerRef, bottom);
  const classNames = ['deck-heading'];
  if (withCardTools) classNames.push('deck-heading-with-card-tools');
  if (bottom !== null) classNames.push('sticky');
  if (pinned) classNames.push('deck-heading-pinned');
  return {
    bottom,
    headerProps: { headerRef, headerClassName: classNames.join(' ') },
  };
}

type HeldBottomOptions = { enabled?: boolean; holdWhileTyping?: boolean };

function useReportedHeldBottom(
  bar: RefObject<HTMLElement | null>,
  report: (bottom: number | null) => void,
  { enabled = true, holdWhileTyping = false }: HeldBottomOptions = {},
) {
  useLayoutEffect(() => {
    const element = bar.current;
    if (!enabled || !element) return;
    const viewport = window.visualViewport ?? window;
    let width = window.innerWidth;
    const measure = () => {
      const top = stickyTop(element);
      const bottom = top + element.offsetHeight;
      const keyboardIgnored = holdWhileTyping && typingInStudySide();
      const visible = visibleViewportEdges(isTextEntryField(document.activeElement) && !keyboardIgnored);
      const leavesRoomForCards = bottom <= (visible.bottom - visible.top) / 2;
      report(top > 0 && leavesRoomForCards ? bottom : null);
    };
    const measureUnlessHeld = () => {
      const keyboardResize = holdWhileTyping && window.innerWidth === width && typingInStudySide();
      width = window.innerWidth;
      if (!keyboardResize) measure();
    };
    measure();
    const sizeChanges = new ResizeObserver(measure);
    sizeChanges.observe(element);
    viewport.addEventListener('resize', measureUnlessHeld);
    return () => {
      viewport.removeEventListener('resize', measureUnlessHeld);
      sizeChanges.disconnect();
      report(null);
    };
  }, [bar, enabled, holdWhileTyping, report]);
}

function stickyTop(element: HTMLElement) {
  return Number.parseFloat(getComputedStyle(element).top) || 0;
}

function DeckBackBar({ deck, backTo }: Readonly<{ deck: Deck; backTo: string }>) {
  return (
    <div className="absolute inset-x-0 bottom-full hidden h-14 items-center gap-1 bg-page px-1 @min-[20rem]/workspace:flex">
      <Link
        to={backTo}
        aria-label="Back to Library"
        className="pressable header-link -ml-1 w-target shrink-0 justify-center"
      >
        <ChevronLeft aria-hidden="true" />
      </Link>
      <div aria-hidden="true" className="min-w-0 leading-tight">
        <p className="truncate text-label font-extrabold tracking-tight">{deck.title}</p>
        <p className="text-support text-muted">{cardCountLabel(deck.cardCount)}</p>
      </div>
    </div>
  );
}

type DeckStudyActionProps = Pick<
  DeckToolbarProps,
  'deck' | 'progress' | 'addButton' | 'startLink' | 'resuming' | 'onAdd' | 'onResume' | 'savedReviewer'
> & { wide: boolean };

export function DeckStudyAction({
  wide,
  deck,
  progress,
  addButton,
  startLink,
  resuming,
  onAdd,
  onResume,
  savedReviewer = false,
}: Readonly<DeckStudyActionProps>) {
  if (!progress) return null;
  const toolbarFill = wide ? 'shrink-0' : 'min-w-fit flex-1';
  const fill = toolbarFill;
  const startLabel = 'Start';
  const kind = studyKind(deck, progress);
  const topic = `${savedReviewer ? 'set' : 'deck'}-${deck.id}`;
  const reviewButton = savedReviewer
    ? `${blueAccentButton} max-w-full wrap-anywhere ${toolbarFill}`
    : `${indigoGlassButton} ${fill}`;
  if (kind === 'resume') {
    return (
      <button
        type="button"
        aria-label={resuming ? undefined : 'Resume reviews'}
        disabled={resuming}
        className={reviewButton}
        onClick={onResume}
      >
        <Play aria-hidden="true" className="size-5 shrink-0" />
        {resuming ? 'Resuming…' : 'Resume'}
      </button>
    );
  }
  if (kind === 'review' || kind === 'start') {
    const action = kind === 'review' ? `Review ${progress.dueCards} due` : startLabel;
    return (
      <Link
        ref={startLink}
        to={reviewTopicPath(topic, kind === 'start')}
        aria-label={startReviewLabel(kind, deck.title, savedReviewer)}
        className={reviewButton}
      >
        {action}
        {wide && <ArrowRight aria-hidden="true" className="size-5 shrink-0" />}
      </Link>
    );
  }
  if (!onAdd) return null;
  return (
    <button ref={addButton} type="button" onClick={onAdd} className={`${addCardButton} ${fill}`}>
      <Plus aria-hidden="true" className="size-5 shrink-0" />
      Add card
    </button>
  );
}

function startReviewLabel(kind: 'review' | 'start', title: string, saved: boolean) {
  if (kind === 'start') return saved ? `Start review: ${title}` : 'Start review';
  return undefined;
}
