import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import {
  ArrowRight,
  ChevronLeft,
  CirclePause,
  ClipboardPaste,
  Clock,
  Info,
  PartyPopper,
  Pencil,
  Play,
  MessageSquareText,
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
import { ActionGroup, ActionRow, ActionRowLink } from './ActionRows';
import { AI_CHAT_HELPER_TITLE } from './AiChatHelperLink';
import { OPENED_FOR_AI_CHAT } from '../../../shared/navigation/routeState';
import { DeckActionMenuHeading, DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { cardToolButton } from './CardListTools';
import { PracticeSuggestionRow, showsPracticeAction, type PracticeEntry } from './PracticeEntry';
import { typingInStudySide } from './useStudySidePlacement';
import { LIBRARY_PATH, pasteCardsPath, reviewTopic, reviewTopicPath } from '../../../shared/navigation/paths';
import { REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';
import {
  blueAccentButton,
  glassOutlineSurface,
  indigoGlassButton,
  textButton,
  accentSecondaryButton,
} from '../../../shared/ui/buttonStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { FlashcardsIcon } from '../../../shared/ui/FlashcardsIcon';
import { IconButton } from '../../../shared/ui/IconButton';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { isTextEntryField } from '../../../shared/ui/textEntryField';
import { visibleViewportEdges } from '../../../shared/ui/useSoftwareKeyboard';
import { PinnedFill } from '../../../shared/ui/PinnedFill';

let reviewDay: Intl.DateTimeFormat | undefined;

const deckStatusPill = 'status-label inline-flex items-center gap-2';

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
        <span className={`${deckStatusPill} bg-subtle`}>
          <CirclePause aria-hidden="true" className="size-4 shrink-0" />
          Paused
        </span>
        {deck.cardCount > 0 && cardCountLabel(deck.cardCount)}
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
        <span className={`${deckStatusPill} min-w-0 bg-success-soft text-success`}>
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
      className={`${deckStatusPill} min-w-0 ${left > 0 ? 'bg-accent-soft text-accent-strong' : 'bg-subtle text-muted'}`}
    >
      <Icon aria-hidden="true" className="size-4 shrink-0" />
      {left > 0 ? `${left} new ${unit} left today` : 'New cards tomorrow'}
    </span>
  );
}

export type DeckSettingsControl = {
  id: string;
  open: boolean;
  onPress: (opener: HTMLElement) => void;
  preload?: () => void;
  label?: string;
};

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
  settingsButton?: Ref<HTMLButtonElement>;
  practice?: PracticeEntry;
  savedSetBack?: string;
  savedReviewer?: boolean;
  stickyBottom: number | null;
  onHeldBottomChange: (bottom: number | null) => void;
};

export function DeckSettingsButton({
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
      onClick={(event) => settings.onPress(event.currentTarget)}
      className={cardToolButton}
    >
      <SlidersHorizontal aria-hidden="true" className="size-5" />
    </button>
  );
}

/** A personal deck opens its settings from its name, so the page needs no settings button. */
export function DeckNameButton({
  settings,
  buttonRef,
  className,
  children,
}: Readonly<{
  settings: DeckSettingsControl;
  buttonRef?: Ref<HTMLButtonElement>;
  className: string;
  children: ReactNode;
}>) {
  return (
    <button
      ref={buttonRef}
      type="button"
      title="Deck settings"
      aria-expanded={settings.open}
      aria-controls={settings.id}
      onPointerDown={settings.preload}
      onClick={(event) => settings.onPress(event.currentTarget)}
      className={className}
    >
      {children}
    </button>
  );
}

export function DeckTitleButton({
  title,
  ...button
}: Readonly<{ title: string; settings: DeckSettingsControl; buttonRef: Ref<HTMLButtonElement> }>) {
  return (
    <DeckNameButton {...button} className="deck-title-button">
      {title}
      <Pencil aria-hidden="true" />
    </DeckNameButton>
  );
}

type DisclosureControl = { id: string; open: boolean; onToggle: () => void };

type DeckStudyPanelProps = Omit<DeckStudyActionProps, 'wide'> & {
  settings?: DeckSettingsControl;
  settingsButton?: Ref<HTMLButtonElement>;
  about?: DisclosureControl;
  practice?: PracticeEntry;
};

const studyPanelAction = `${glassOutlineSurface} pressable rounded-control text-accent inline-flex min-h-target min-w-0 flex-col items-center justify-center gap-1 px-1 pt-3 pb-2 text-center text-label font-semibold wrap-anywhere @min-[28rem]/study:flex-row @min-[28rem]/study:gap-2 @min-[28rem]/study:px-3 @min-[28rem]/study:pt-[calc(0.5rem-1px)] @min-[28rem]/study:pb-[calc(0.5rem+1px)] border`;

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
      <div
        className={`grid gap-2 empty:hidden ${practiceAction ? 'grid-cols-[auto_minmax(0,1fr)] [&>:only-child]:col-span-full' : ''}`}
      >
        {practiceAction && (
          <button
            type="button"
            aria-label="Focus practice"
            aria-haspopup="dialog"
            onClick={(event) => practice.onOpen(event.currentTarget)}
            className={accentSecondaryButton}
          >
            <Target aria-hidden="true" className="size-5 shrink-0" />
            Practice
          </button>
        )}
        <DeckStudyAction {...study} wide />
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
        {settings && (
          <button
            ref={settingsButton}
            type="button"
            aria-label={settings.label}
            aria-expanded={settings.open}
            aria-controls={settings.id}
            onClick={(event) => settings.onPress(event.currentTarget)}
            className={studyPanelAction}
          >
            <SlidersHorizontal aria-hidden="true" className="size-5 shrink-0" />
            Settings
          </button>
        )}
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
  pager,
  children,
}: Readonly<
  Pick<DeckToolbarProps, 'term' | 'onSearch' | 'onClearSearch' | 'searchesLoadedCards'> & {
    pager?: ReactNode;
    children?: ReactNode;
  }
>) {
  const field = (
    <DeckSearch
      term={term}
      onSearch={onSearch}
      onClear={onClearSearch}
      searchesLoadedCards={searchesLoadedCards}
      placeholder={pager ? 'Search' : undefined}
    />
  );
  return (
    <div className="@container/deck-tools min-w-0 flex-1 basis-full">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className={`min-w-32 flex-1 ${pager ? '@max-[20rem]/deck-tools:basis-full' : ''}`}>{field}</div>
        {pager}
        {children}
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
    settings,
    settingsButton: settingsRef,
    savedReviewer,
    savedSetBack,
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
  const studyAction = <DeckStudyAction {...props} wide={false} />;
  const settingsCircle = savedReviewer && settings && (
    <DeckSettingsButton settings={settings} buttonRef={settingsRef} />
  );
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
        <button type="button" onClick={closeSearch} className={textButton}>
          Cancel
        </button>
      </>
    );
  } else {
    tools = (
      <OneRowActions
        {...props}
        addIsStudyAction={addIsStudyAction}
        searchToggle={searchToggle}
        settingsCircle={settingsCircle}
        studyAction={studyAction}
      />
    );
  }
  return (
    <>
      <div ref={titleMarker} />
      <div
        ref={bar}
        data-stuck={showBackBar || undefined}
        className={`deck-toolbar z-(--layer-sticky) -mx-1 mb-1 flex flex-wrap items-center gap-2 px-1 py-2 data-stuck:shadow-[0_1px_0_var(--color-line)] ${stickyBottom === null ? '' : 'sticky'}`}
      >
        {showBackBar && (
          <DeckBackBar
            deck={deck}
            backTo={savedSetBack ?? LIBRARY_PATH}
            settings={savedReviewer ? undefined : settings}
          />
        )}
        {tools}
        <PinnedFill />
      </div>
    </>
  );
}

type OneRowActionsProps = Pick<
  DeckToolbarProps,
  'deck' | 'addButton' | 'onAdd' | 'collectionAction' | 'savedReviewer' | 'practice'
> & {
  addIsStudyAction: boolean;
  searchToggle: ReactNode;
  settingsCircle: ReactNode;
  studyAction: ReactNode;
};

function OneRowActions({
  deck,
  addButton,
  onAdd,
  collectionAction,
  savedReviewer,
  practice,
  addIsStudyAction,
  searchToggle,
  settingsCircle,
  studyAction,
}: Readonly<OneRowActionsProps>) {
  return (
    <>
      {onAdd && !addIsStudyAction && <DeckAddMenu deckId={deck.id} addButton={addButton} onAdd={onAdd} look="circle" />}
      {collectionAction}
      {(savedReviewer || deck.cardCount > 0) && searchToggle}
      {practice && showsPracticeAction(practice) && <PracticeCircle onOpen={practice.onOpen} />}
      {settingsCircle}
      {onAdd && addIsStudyAction ? (
        <DeckAddMenu deckId={deck.id} addButton={addButton} onAdd={onAdd} look="fill" />
      ) : (
        studyAction
      )}
    </>
  );
}

function PracticeCircle({ onOpen }: Readonly<Pick<PracticeEntry, 'onOpen'>>) {
  return (
    <IconButton
      label="Focus practice"
      aria-haspopup="dialog"
      onClick={(event) => onOpen(event.currentTarget)}
      className={cardToolButton}
    >
      <Target aria-hidden="true" className="size-5" />
    </IconButton>
  );
}

const addMenuButton = `${accentSecondaryButton} flex-1 wrap-break-word`;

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
      <div className={`flex max-w-full items-stretch ${look === 'fill' ? 'flex-1' : ''}`}>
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
        <DeckActionModal headingId={headingId} view="menu" onBack={close} onCloseGesture={close}>
          <DeckActionMenuHeading headingId={headingId} title="Add cards" closeLabel="Close add cards" onClose={close} />
          <div className="dialog-scroll">
            <ActionGroup>
              <ActionRow
                icon={Plus}
                label="Add card"
                onClick={() => {
                  setMenuOpen(false);
                  onAdd();
                }}
              />
              <ActionRowLink
                icon={MessageSquareText}
                label={AI_CHAT_HELPER_TITLE}
                to={pasteCardsPath(deckId)}
                state={OPENED_FOR_AI_CHAT}
              />
              <ActionRowLink icon={ClipboardPaste} label="Paste cards" to={pasteCardsPath(deckId)} />
            </ActionGroup>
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
    const update = () => setHeld(window.scrollY > 0 && target.getBoundingClientRect().top < holdLine);
    const watcher = new IntersectionObserver(update, { rootMargin: `${-holdLine}px 0px 0px 0px`, threshold: 1 });
    watcher.observe(target);
    window.addEventListener('scroll', update, { passive: true });
    return () => {
      watcher.disconnect();
      window.removeEventListener('scroll', update);
    };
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

/** A sheet covers the page while its field has the keyboard, so the bar behind it stays as it was. */
function typingOnPage() {
  const focused = document.activeElement;
  return isTextEntryField(focused) && focused.closest('dialog[open]') === null;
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
      const visible = visibleViewportEdges(typingOnPage() && !keyboardIgnored);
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

function DeckBackBar({
  deck,
  backTo,
  settings,
}: Readonly<{ deck: Deck; backTo: string; settings?: DeckSettingsControl }>) {
  const name = <span className="block truncate text-label font-bold tracking-tight">{deck.title}</span>;
  const count = (
    <span aria-hidden="true" className="block text-label text-muted">
      {cardCountLabel(deck.cardCount)}
    </span>
  );
  return (
    <div className="deck-back-bar absolute inset-x-0 bottom-full hidden h-14 items-center gap-1 px-1 @min-[20rem]/workspace:flex">
      <Link
        to={backTo}
        aria-label="Back to Library"
        className="pressable header-link -ml-1 w-target shrink-0 justify-center"
      >
        <ChevronLeft aria-hidden="true" />
      </Link>
      {settings ? (
        <DeckNameButton settings={settings} className="deck-bar-name min-h-target min-w-0 text-start">
          <span className="flex min-w-0 items-center gap-1">
            {name}
            <Pencil aria-hidden="true" className="size-4 shrink-0 text-accent opacity-85" />
          </span>
          {count}
        </DeckNameButton>
      ) : (
        <div aria-hidden="true" className="min-w-0">
          {name}
          {count}
        </div>
      )}
      <PinnedFill />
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
  const fill = wide ? 'shrink-0' : 'min-w-fit flex-1';
  const kind = studyKind(deck, progress);
  const topic = reviewTopic(savedReviewer ? 'set' : 'deck', deck.id);
  const reviewButton = savedReviewer
    ? `${blueAccentButton} max-w-full wrap-anywhere ${fill}`
    : `${indigoGlassButton} ${fill}`;
  if (kind === 'resume') {
    if (!onResume) return null;
    return (
      <FocusKeepingButton
        aria-label={resuming ? undefined : 'Resume reviews'}
        unavailable={Boolean(resuming)}
        aria-busy={resuming}
        className={reviewButton}
        onClick={onResume}
      >
        <Play aria-hidden="true" className="size-5 shrink-0" />
        {resuming ? 'Resuming…' : 'Resume'}
      </FocusKeepingButton>
    );
  }
  if (kind === 'review' || kind === 'start') {
    const action = kind === 'review' ? `Review ${progress.dueCards} due` : 'Start';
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
    <button ref={addButton} type="button" onClick={onAdd} className={`${accentSecondaryButton} ${fill}`}>
      <Plus aria-hidden="true" className="size-5 shrink-0" />
      Add card
    </button>
  );
}

function startReviewLabel(kind: 'review' | 'start', title: string, saved: boolean) {
  if (kind === 'start') return saved ? `Start review: ${title}` : 'Start review';
  return undefined;
}
