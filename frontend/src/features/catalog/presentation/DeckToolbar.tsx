import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  CirclePause,
  ClipboardPaste,
  Clock,
  PartyPopper,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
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
import { CardSelectButton, deckTool, deckToolGlass } from './CardListTools';
import { CardScope, DueFilter, type DueFilterProps } from './DueFilter';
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

let reviewDay: Intl.DateTimeFormat | undefined;

export const cardToolButton = `${glassOutlineSurface} ${deckTool} grid size-12 shrink-0 place-items-center border`;
const addCardButton = `${deckToolGlass} inline-flex min-h-12 items-center justify-center gap-2 px-5 ${pillPaddingY} text-center text-label font-semibold`;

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
  savedSetBack?: string;
  savedReviewer?: boolean;
  stickyBottom: number | null;
  onHeldBottomChange: (bottom: number | null) => void;
};

type DeckSettingsControl = { id: string; open: boolean; onToggle: () => void; label?: string };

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
  collectionAction?: ReactNode;
  settings: DeckSettingsControl;
  settingsButton: Ref<HTMLButtonElement>;
};

export function DeckHeadingActions({
  settings,
  settingsButton,
  onAdd,
  collectionAction,
  ...study
}: Readonly<DeckHeadingActionsProps>) {
  return (
    <div className="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2">
      {onAdd && <DeckAddMenu deckId={study.deck.id} addButton={study.addButton} onAdd={onAdd} wide />}
      {collectionAction}
      <DeckSettingsButton settings={settings} buttonRef={settingsButton} />
      <DeckStudyAction {...study} wide />
    </div>
  );
}

export function DeckListTools({
  term,
  onSearch,
  onClearSearch,
  filter,
  phone = false,
  className = '',
  children,
}: Readonly<
  Pick<DeckToolbarProps, 'term' | 'onSearch' | 'onClearSearch' | 'filter'> & {
    phone?: boolean;
    className?: string;
    children?: ReactNode;
  }
>) {
  const inlineFilter = phone ? undefined : filter;
  const scope = phone ? filter : undefined;
  return (
    <div
      className={`flex min-w-0 flex-wrap gap-2 ${filter ? 'items-center' : 'items-start'} ${phone ? '' : 'flex-[1_1_25rem]'} ${className}`}
    >
      {inlineFilter && <DueFilter {...inlineFilter} />}
      <DeckSearch term={term} onSearch={onSearch} onClear={onClearSearch} compact={Boolean(scope)} />
      {scope && <CardScope {...scope} />}
      {children}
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
    addButton,
    settings,
    settingsButton: settingsRef,
    savedSetBack,
    savedReviewer,
    collectionAction,
    phoneActions,
    selectableCards,
    onSelectCards,
    onAdd,
    filter,
    stickyBottom,
    onHeldBottomChange,
  } = props;
  const [searching, setSearching] = useState(false);
  const titleMarker = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const showBackBar = useHeldAtStickyTop(titleMarker, bar, stickyBottom);
  useReportedHeldBottom(bar, onHeldBottomChange);
  const kind = progress && studyKind(deck, progress);
  const addIsStudyAction = kind === 'add';
  const studyAction = <DeckStudyAction {...props} wide={false} />;
  const settingsButton = settings && <DeckSettingsButton settings={settings} buttonRef={settingsRef} />;
  const showSearchRow = savedReviewer || (phoneActions && (deck.cardCount > 0 || term));
  const useScopeMenu = Boolean(showSearchRow && filter);
  let tools: ReactNode;
  if (phoneActions && onAdd) {
    tools = (
      <>
        <DeckAddMenu
          deckId={deck.id}
          addButton={addButton}
          grow={addIsStudyAction}
          settingsButton={settingsButton}
          onAdd={onAdd}
        />
        {!addIsStudyAction && studyAction}
      </>
    );
  } else if (savedReviewer) {
    tools = (
      <>
        {collectionAction}
        {settingsButton}
        {studyAction}
      </>
    );
  } else if (searching || term) {
    tools = (
      <>
        <DeckSearch term={term} onSearch={onSearch} onClear={onClearSearch} focusOnMount={searching} />
        <button
          type="button"
          onClick={() => {
            setSearching(false);
            onClearSearch();
          }}
          className="pressable min-h-12 shrink-0 rounded-full px-2 text-label font-semibold text-accent"
        >
          Cancel
        </button>
      </>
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
        <button type="button" aria-label="Search cards" onClick={() => setSearching(true)} className={cardToolButton}>
          <Search aria-hidden="true" className="size-5" />
        </button>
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
        className={`deck-toolbar z-10 -mx-1 mb-1 flex flex-wrap items-center gap-x-2 bg-page px-1 py-2 data-stuck:shadow-[0_1px_0_var(--color-line)] ${useScopeMenu ? 'gap-y-3' : 'gap-y-2'} ${stickyBottom !== null ? 'sticky' : ''}`}
      >
        {showBackBar && <DeckBackBar deck={deck} backTo={savedSetBack ?? LIBRARY_PATH} />}
        {tools}
        {filter && !useScopeMenu && (
          <div className="mb-3 min-w-0 basis-full">
            <DueFilter {...filter} />
          </div>
        )}
        {showSearchRow && (
          <DeckListTools
            term={term}
            onSearch={onSearch}
            onClearSearch={onClearSearch}
            filter={filter}
            phone
            className={`basis-full justify-end ${useScopeMenu ? '' : 'pt-1.5'}`}
          >
            {Boolean(selectableCards) && onSelectCards && (
              <CardSelectButton onSelect={onSelectCards} compact={useScopeMenu} />
            )}
          </DeckListTools>
        )}
      </div>
    </>
  );
}

function DeckAddMenu({
  deckId,
  addButton,
  grow = false,
  settingsButton,
  onAdd,
  wide = false,
}: Readonly<{
  deckId: string;
  addButton?: Ref<HTMLButtonElement>;
  grow?: boolean;
  settingsButton?: ReactNode;
  onAdd: () => void;
  wide?: boolean;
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
      <div className={`flex min-w-0 max-w-full items-stretch gap-2 ${grow ? 'flex-1' : ''}`}>
        <button
          ref={addButton}
          type="button"
          aria-haspopup="dialog"
          onClick={(event) => {
            trigger.current = event.currentTarget;
            setMenuOpen(true);
          }}
          className={`${deckToolGlass} inline-flex min-h-12 min-w-0 flex-1 items-center justify-center gap-1.5 px-3 ${pillPaddingY} text-center text-label font-semibold wrap-anywhere`}
        >
          <Plus aria-hidden="true" className="size-4 shrink-0" />
          Add cards
          {wide && <ChevronDown aria-hidden="true" className="size-4 shrink-0" />}
        </button>
        {settingsButton}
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
  marker: RefObject<HTMLElement | null>,
  bar: RefObject<HTMLElement | null>,
  stickyBottom: number | null,
) {
  const [held, setHeld] = useState(false);
  useEffect(() => {
    const target = marker.current;
    const element = bar.current;
    if (!target || !element || stickyBottom === null) return;
    const offset = stickyTop(element);
    const watcher = new IntersectionObserver(() => setHeld(target.getBoundingClientRect().top < offset), {
      rootMargin: `${-offset}px 0px 0px 0px`,
    });
    watcher.observe(target);
    return () => watcher.disconnect();
  }, [marker, bar, stickyBottom]);
  return stickyBottom !== null && held;
}

export function useDeckHeading(enabled: boolean, withCardTools: boolean) {
  const headerRef = useRef<HTMLDivElement>(null);
  const [bottom, setBottom] = useState<number | null>(null);
  useReportedHeldBottom(headerRef, setBottom, enabled);
  return {
    bottom,
    headerProps: {
      headerRef,
      headerClassName: `deck-heading${withCardTools ? ' deck-heading-with-card-tools' : ''}${bottom === null ? '' : ' sticky'}`,
    },
  };
}

function useReportedHeldBottom(
  bar: RefObject<HTMLElement | null>,
  report: (bottom: number | null) => void,
  enabled = true,
) {
  useLayoutEffect(() => {
    const element = bar.current;
    if (!enabled || !element) return;
    const viewport = window.visualViewport ?? window;
    const measure = () => {
      const top = stickyTop(element);
      const bottom = top + element.offsetHeight;
      const height = window.visualViewport?.height ?? window.innerHeight;
      const leavesRoomForCards = bottom <= height / 2;
      report(top > 0 && leavesRoomForCards ? bottom : null);
    };
    measure();
    const sizeChanges = new ResizeObserver(measure);
    sizeChanges.observe(element);
    viewport.addEventListener('resize', measure);
    return () => {
      viewport.removeEventListener('resize', measure);
      sizeChanges.disconnect();
      report(null);
    };
  }, [bar, enabled, report]);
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
        className="pressable header-link -ml-1 w-12 shrink-0 justify-center"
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
