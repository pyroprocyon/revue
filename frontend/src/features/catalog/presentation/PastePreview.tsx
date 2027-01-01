import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { SearchResultStatus, noMatchesText } from '../../../shared/ui/SearchResultStatus';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { ChevronLeft, ImageOff, Undo2, VolumeX, Layers } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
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
import { useNavigate } from 'react-router';
import { CARD_FIELD_MAX_LENGTH, type CardToImport } from '../application/decks';
import {
  cardProblems,
  needsFix,
  type CardProblems,
  type PastedCard,
  type RemovedMedia,
} from '../application/pastedCards';
import type { CardActionOpening } from './CardActionsDialog';
import { ContentListRow } from '../../../shared/ui/ContentListRow';
import { CardSearchField } from './DeckSearch';
import { DeferredCardActions } from './DeferredCardActions';
import { useActionLongPress } from './useActionLongPress';
import { CardSelectButton, cardListTools, cardListQuestion } from './CardListTools';
import { twoPanes } from './cardBrowserLayout';
import { useDeckGateway } from './DeckProvider';
import { ImportExamNote } from './ImportExamNote';
import { reservedCapacityMessage } from '../../../shared/ui/reservedCapacityMessage';
import { DeckWriteProblem } from './DeckWriteProblem';
import { PasteActions } from './PasteActions';
import { ROW_SELECTION_HINT, moveRowSelection } from './rowSelection';
import { TextField } from '../../../shared/ui/TextField';
import { DECKS_UNAVAILABLE_TEXT } from './decksUnavailable';
import type { DeckWriteState, useDeckWrite } from './useDecks';
import { useTwoPanes } from './useTwoPanes';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { useNearestExamDay } from '../../../shared/product/nearestExamDayContext';
import { deckPath, pasteCardsPath } from '../../../shared/navigation/paths';
import { importedCardsState } from '../../../shared/navigation/routeState';
import { useSessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { NavigationLink } from '../../../shared/ui/NavigationLink';
import { useFocusWithoutPageScroll } from '../../../shared/ui/useFocusWithoutPageScroll';
import { useSoftwareKeyboard } from '../../../shared/ui/useSoftwareKeyboard';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import {
  confirmationChoiceButton,
  destructiveGlassOutlineButton,
  indigoGlassButton,
  textButton,
  accentSecondaryButton,
} from '../../../shared/ui/buttonStyles';
import { cardCountLabel, cardNoun } from '../../../shared/ui/cardCount';
import { useStillMounted } from '../../../shared/ui/useStillMounted';

/** The import waits until the deck is found, so the learner sees where the cards go before they save. */
export type ImportDestination =
  | { status: 'found'; title: string }
  | { status: 'loading' }
  | { status: 'missing' }
  | { status: 'signed-out' }
  | { status: 'failed'; unavailable: boolean; retrying: boolean; onRetry: () => void };
type UnconfirmedDestination = Exclude<ImportDestination, { status: 'found' | 'signed-out' }>;
type PreviewRow = PastedCard & { key: number };
type RemovedRow = { row: PreviewRow; index: number };
type FocusTarget = { part: 'undo' } | { part: 'header' | 'problem' | 'field'; key: number };
type ProblemText = { [Field in keyof CardProblems]: Record<NonNullable<CardProblems[Field]>, string> };

const FIELD_PROBLEM_TEXT: ProblemText = {
  question: {
    missing: 'Add a question.',
    'too-long': `Shorten the question to ${CARD_FIELD_MAX_LENGTH.question} characters.`,
  },
  answer: {
    missing: 'Add an answer.',
    'too-long': `Max ${CARD_FIELD_MAX_LENGTH.answer} characters. Move details to Explanation.`,
  },
  explanation: {
    'too-long': `Shorten the explanation to ${CARD_FIELD_MAX_LENGTH.explanation.toLocaleString('en-US')} characters.`,
  },
};

const ROW_PROBLEM_TEXT: ProblemText = {
  question: { missing: 'Needs a question', 'too-long': 'Question too long' },
  answer: { missing: 'Needs an answer', 'too-long': 'Answer too long' },
  explanation: { 'too-long': 'Explanation too long' },
};

type PastePreviewProps = {
  username: string;
  deckId: string;
  destination: ImportDestination;
  requestId: string;
  cards: PastedCard[];
  leftOut: string[];
  fromAiChat: boolean;
  write: ReturnType<typeof useDeckWrite>;
  /** Receives the cards when the learner changed them here, so the text can keep those changes. */
  onEditText: (editedCards: PastedCard[] | null) => void;
  onImported: () => void;
  /** Set when the cards show beside the pasted text, which follows every change made here. */
  onCardsChange?: (cards: PastedCard[]) => void;
};

export function PastePreview({
  username,
  deckId,
  destination,
  requestId,
  cards,
  leftOut,
  fromAiChat,
  write,
  onEditText,
  onImported,
  onCardsChange,
}: Readonly<PastePreviewProps>) {
  const gateway = useDeckGateway();
  const client = useQueryClient();
  const navigate = useNavigate();
  const redirectAfterExpiration = useSessionExpiredRedirect();
  const requestFocus = useContext(FocusRequestContext);
  const stillMounted = useStillMounted();
  const [rows, setRows] = useState<PreviewRow[]>(() => cards.map((card, key) => ({ ...card, key })));
  // Editing a card beside the text rewrites that text without these lines, so the preview keeps the ones it opened with.
  const [shownLeftOut] = useState(leftOut);
  const besideText = onCardsChange !== undefined;
  const [openKey, setOpenKey] = useState<number | null>(() => initialOpenKey(rows, onCardsChange));
  const [highlightedKey, setHighlightedKey] = useState(() => firstRowKey(rows));
  const [search, setSearch] = useState('');
  const [edited, setEdited] = useState(false);
  const [removed, setRemoved] = useState<RemovedRow[] | null>(null);
  const [cardActions, setCardActions] = useState<CardActionOpening | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const [panes, measuredWide] = useTwoPanes();
  const wide = splitsIntoPanes(measuredWide, besideText);
  const cardArea = useRef<HTMLFieldSetElement>(null);
  const undoButton = useRef<HTMLButtonElement>(null);
  const dock = useRef<HTMLDivElement>(null);
  const previewPane = useRef<HTMLDivElement>(null);
  const keysHintId = useId();
  const hold = useActionLongPress((id, trigger) => setCardActions({ id, trigger }), 'card');
  const term = search.trim().toLowerCase();
  const matching = term ? rows.filter((row) => matchesSearch(row, term)) : rows;
  const openRow = rows.find((row) => row.key === openKey);
  const cardsToFix = rows.filter(needsFix).length;
  const availableCards = capacityBelowBatch(write.state, rows.length);
  const capacityWait =
    write.state.status === 'failed' && write.state.reason === 'card-limit'
      ? reservedCapacityMessage(write.state.retryAfterSeconds)
      : null;
  const canEditBatch = destination.status === 'found' && availableCards !== null && cardsToFix === 0 && !capacityWait;
  const retryImport = write.state.status === 'failed' && write.state.reason === 'unknown';
  const actionLabel = previewActionLabel(cardsToFix, rows.length, canEditBatch, retryImport);
  const paneRow = wide ? (openRow ?? matching.find(needsFix) ?? matching[0]) : undefined;
  // Fixing the fallback card changes which card the fallback picks, so the pane keeps the card it shows.
  if (paneRow && paneRow.key !== openKey) setOpenKey(paneRow.key);
  const listOpenKey = wide ? null : openKey;
  const matchingKeys = new Set(matching.map(({ key }) => key));
  const tabStop = matching.find((row) => row === paneRow)?.key ?? matching[0]?.key;
  const split = wide && rows.length > 0;
  useImportFeedback({ rows, removed, retryImport, saving: write.saving, onUndo: undoRemoval });

  useEffect(() => {
    if (focusTarget === null) return;
    const target = focusTarget.part === 'undo' ? undoButton.current : previewCardPart(cardArea.current, focusTarget);
    return focusPreviewTarget(target, dock, requestFocus);
  }, [focusTarget, requestFocus]);

  function showRows(next: PreviewRow[]) {
    setRows(next);
    reportCards(onCardsChange, next);
  }

  function updateRow(key: number, change: Partial<PastedCard>) {
    showRows(rows.map((row) => (row.key === key ? { ...row, ...change } : row)));
    setEdited(true);
  }

  function toggle(key: number) {
    setHighlightedKey(key);
    setOpenKey(openKey === key ? null : key);
    setFocusTarget({ part: 'header', key });
  }

  function openCard(key: number) {
    if (wide) setOpenKey(key);
    else toggle(key);
  }

  function updateSearch(value: string) {
    setSearch(value);
    const nextTerm = value.trim().toLowerCase();
    setOpenKey(wide && openRow && matchesSearch(openRow, nextTerm) ? openRow.key : null);
  }

  function removeCards(ids: readonly string[]) {
    const keys = new Set(ids.map(Number));
    const batch = rows.flatMap((row, index) => (keys.has(row.key) ? [{ row, index }] : []));
    if (!batch.length) return;
    setCardActions(null);
    setRemoved(batch);
    showRows(rows.filter((item) => !keys.has(item.key)));
    if (openKey !== null && keys.has(openKey)) setOpenKey(null);
    setEdited(true);
    const removingAll = batch.length === rows.length;
    setAnnouncement(removingAll ? `${cardCountLabel(batch.length)} removed.` : '');
    setFocusTarget(removingAll ? { part: 'undo' } : null);
  }

  function undoRemoval(batch: RemovedRow[]) {
    if (write.saving) return;
    const restored = [...rows];
    for (const { row, index } of batch) restored.splice(index, 0, row);
    const key = batch[0].row.key;
    if (!matchesSearch(batch[0].row, term)) setSearch('');
    showRows(restored);
    setRemoved(null);
    setOpenKey(key);
    setAnnouncement(batch.length === 1 ? 'Card restored.' : `${cardCountLabel(batch.length)} restored.`);
    setFocusTarget({ part: 'header', key });
  }

  function closeCardActions() {
    const trigger = cardActions?.trigger;
    setCardActions(null);
    requestAnimationFrame(() => requestFocus(trigger?.isConnected ? trigger : cardArea.current));
  }

  function editFromActions(id: string) {
    const key = Number(id);
    setCardActions(null);
    setOpenKey(key);
    setFocusTarget({ part: 'field', key });
  }

  function showFirstCardToFix() {
    const key = firstKeyNeedingFix(rows);
    if (key === null) return;
    if (!matchingKeys.has(key)) setSearch('');
    setOpenKey(key);
    setFocusTarget({ part: 'problem', key });
  }

  function confirmImport() {
    if (cardsToFix > 0) {
      showFirstCardToFix();
      return;
    }
    const confirmed = rows.map(cardToImport);
    void write.run(
      () => gateway.importCards(deckId, { cards: confirmed, fromAiChat }, requestId),
      (result) => {
        if (!stillMounted.current) return;
        onImported();
        client.removeQueries({ queryKey: deckKeys.cardPages(username, deckId) });
        void navigate(deckPath(deckId), { replace: true, state: importedCardsState(result.importedCards) });
      },
    );
  }

  function editText() {
    onEditText(edited ? rows : null);
  }

  function renderItem(item: ListItem) {
    if (item.kind === 'removed') {
      return (
        <RemovedPlaceholder
          key="removed"
          removed={item.removed}
          undoRef={undoButton}
          onUndo={() => undoRemoval(item.removed)}
          onEditText={editText}
        />
      );
    }
    if (item.row.key === listOpenKey) {
      return (
        <InlineCardEditor
          key={item.row.key}
          dock={dock}
          row={item.row}
          number={item.number}
          cardCount={rows.length}
          onClose={() => toggle(item.row.key)}
          onChange={(change) => updateRow(item.row.key, change)}
          onRemove={() => removeCards([String(item.row.key)])}
        />
      );
    }
    return (
      <CardRow
        key={item.row.key}
        row={item.row}
        number={item.number}
        selection={
          wide ? { selected: item.row.key === paneRow?.key, tabStop: item.row.key === tabStop, keysHintId } : undefined
        }
        besideText={besideText}
        highlighted={item.row.key === highlightedKey}
        onOpen={() => openCard(item.row.key)}
      />
    );
  }

  const items = previewRows(rows, removed, matchingKeys, listOpenKey);
  const destinationTitle = destination.status === 'found' && (
    <>
      For <span className="font-semibold text-ink">{destination.title}</span>
    </>
  );
  const previewContent = (
    <fieldset {...hold} ref={cardArea} disabled={write.saving} aria-busy={write.saving} className="grid min-w-0 gap-3">
      <output className="sr-only">{announcement}</output>
      {rows.length === 0 && removed === null && (
        <MessageCard
          icon={Layers}
          title="No cards left to import"
          actions={
            !besideText && (
              <button type="button" onClick={editText} className={accentSecondaryButton}>
                Edit text
              </button>
            )
          }
        >
          Edit your text to add cards.
        </MessageCard>
      )}
      <div ref={panes} className={split ? twoPanes : 'paste-preview-content grid'}>
        <div className="grid min-w-0 content-start gap-3">
          <PreviewListTop
            besideText={besideText}
            cardCount={rows.length}
            search={search}
            onSearch={updateSearch}
            selectDisabled={matching.length === 0}
            onSelect={(trigger) => setCardActions({ id: null, trigger })}
          />
          {items.length === 0 && rows.length > 0 && (
            <SearchResultStatus onClear={() => updateSearch('')}>{noMatchesText('cards', search)}</SearchResultStatus>
          )}
          {items.length > 0 && (
            <ol
              aria-label="Cards to import"
              data-wide={wide || undefined}
              className={`paste-preview-list @container/preview grid ${rows.length > 0 ? 'content-list rounded-card pearl-card-finish p-1' : ''}`}
            >
              {items.map(renderItem)}
            </ol>
          )}
        </div>
        <div ref={previewPane} className={split ? 'paste-preview-pane' : 'contents'}>
          {paneRow && (
            <PaneCardEditor
              key={paneRow.key}
              previewPane={previewPane}
              row={paneRow}
              number={rows.indexOf(paneRow) + 1}
              cardCount={rows.length}
              onChange={(change) => updateRow(paneRow.key, change)}
              onRemove={() => removeCards([String(paneRow.key)])}
            />
          )}
          <ImportActions
            dock={dock}
            split={split}
            besideText={besideText}
            destination={destination}
            write={write}
            deckId={deckId}
            cardCount={rows.length}
            signIn={() => redirectAfterExpiration(pasteCardsPath(deckId))}
            onImport={canEditBatch ? editText : confirmImport}
            label={actionLabel}
          />
        </div>
      </div>
      {wide && (
        <p id={keysHintId} hidden>
          {ROW_SELECTION_HINT}
        </p>
      )}
      {cardActions && (
        <DeferredCardActions
          cards={matching.map(({ key, question }) => ({ id: String(key), question }))}
          opening={cardActions}
          preview
          matchingOnly={Boolean(term)}
          onClose={closeCardActions}
          onEdit={editFromActions}
          onRemove={removeCards}
        />
      )}
    </fieldset>
  );
  return (
    <PreviewFrame
      besideText={besideText}
      leftOut={shownLeftOut}
      aboveTitle={<EditTextButton onClick={editText} disabled={write.saving} />}
      subtitle={destinationTitle}
      status={canEditBatch && <CapacityStatus available={availableCards} cards={rows.length} onRetry={confirmImport} />}
    >
      {previewContent}
    </PreviewFrame>
  );
}

function splitsIntoPanes(measuredWide: boolean, besideText: boolean) {
  return measuredWide && !besideText;
}

function reportCards(onCardsChange: PastePreviewProps['onCardsChange'], rows: PreviewRow[]) {
  onCardsChange?.(rows);
}

function firstRowKey(rows: readonly PreviewRow[]): number | undefined {
  return rows[0]?.key;
}

function PreviewFrame({
  besideText,
  leftOut,
  aboveTitle,
  subtitle,
  status,
  children,
}: Readonly<{
  besideText: boolean;
  leftOut: string[];
  aboveTitle: ReactNode;
  subtitle: ReactNode;
  status: ReactNode;
  children: ReactNode;
}>) {
  const examDay = useNearestExamDay();
  const statusWithExam = (status || examDay || leftOut.length > 0) && (
    <div className="grid gap-2">
      {leftOut.length > 0 && <LeftOutLines lines={leftOut} />}
      {status}
      {examDay && <ImportExamNote day={examDay} />}
    </div>
  );
  if (besideText) {
    return (
      <div className="grid min-w-0 content-start gap-3">
        {statusWithExam}
        {children}
      </div>
    );
  }
  return (
    <WorkspacePage
      className="paste-preview-page"
      title="Preview cards"
      aboveTitle={aboveTitle}
      subtitle={subtitle}
      status={statusWithExam}
    >
      {children}
    </WorkspacePage>
  );
}

/** A skipped line can be a question whose answer got lost, so it never disappears unseen. */
function LeftOutLines({ lines }: Readonly<{ lines: string[] }>) {
  const [open, setOpen] = useState(false);
  const listId = useId();
  const count = lines.length === 1 ? '1 line that isn’t a card' : `${lines.length} lines that aren’t cards`;
  return (
    <div className="-mt-2 text-label sm:mt-0">
      <div className="flex flex-wrap items-center gap-x-2">
        <p className="text-muted-on-page">Left out {count}</p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={listId}
          onClick={() => setOpen(!open)}
          className={textButton}
        >
          {open ? 'Hide' : 'Show'}
        </button>
      </div>
      <ul id={listId} hidden={!open} className="grid gap-1 text-ink">
        {lines.map((line, index) => (
          <li key={`${index}-${line}`} className="wrap-anywhere">
            “{line}”
          </li>
        ))}
      </ul>
    </div>
  );
}

function ImportActions({
  dock,
  split,
  besideText,
  destination,
  write,
  deckId,
  cardCount,
  signIn,
  onImport,
  label,
}: Readonly<{
  dock: RefObject<HTMLDivElement | null>;
  split: boolean;
  besideText: boolean;
  destination: ImportDestination;
  write: ReturnType<typeof useDeckWrite>;
  deckId: string;
  cardCount: number;
  signIn: () => void;
  onImport: () => void;
  label: string;
}>) {
  if (cardCount === 0) return null;
  const placement = actionPlacement(split, besideText);
  const expiredWrite = write.state.status === 'failed' && write.state.reason === 'signed-out';
  if (destination.status === 'signed-out' || expiredWrite) {
    return (
      <PasteActions ref={dock} placement={placement} dockOnPhone>
        <ImportProblemMessage message="Your session expired. Choose Edit text to copy your cards before you sign in again." />
        <button type="button" className={indigoGlassButton} onClick={signIn}>
          Sign in again
        </button>
      </PasteActions>
    );
  }
  return (
    <PasteActions ref={dock} placement={placement} dockOnPhone>
      {destination.status === 'found' ? (
        <ImportProblem state={write.state} cardCount={cardCount} deckId={deckId} />
      ) : (
        <DestinationProblem destination={destination} />
      )}
      <button type="button" onClick={onImport} disabled={destination.status !== 'found'} className={indigoGlassButton}>
        {write.saving ? 'Importing…' : label}
      </button>
    </PasteActions>
  );
}

function PreviewListTop({
  besideText,
  cardCount,
  search,
  onSearch,
  selectDisabled,
  onSelect,
}: Readonly<{
  besideText: boolean;
  cardCount: number;
  search: string;
  onSearch: (value: string) => void;
  selectDisabled: boolean;
  onSelect: (trigger: HTMLElement) => void;
}>) {
  if (cardCount === 0) return null;
  if (besideText) {
    return (
      <p className="text-label font-semibold text-muted">{cardCountLabel(cardCount)} found · tap one to edit it</p>
    );
  }
  return (
    <div className={cardListTools}>
      <PreviewCardSearch value={search} onChange={onSearch} />
      <CardSelectButton disabled={selectDisabled} onSelect={onSelect} />
    </div>
  );
}

function initialOpenKey(rows: PreviewRow[], onCardsChange: PastePreviewProps['onCardsChange']) {
  return onCardsChange ? null : firstKeyNeedingFix(rows);
}

function actionPlacement(split: boolean, besideText: boolean) {
  if (besideText) return 'beside';
  return split ? 'pane' : 'list';
}

function previewActionLabel(cardsToFix: number, cards: number, editBatch: boolean, retry: boolean) {
  if (cardsToFix > 0) return `Fix ${cardCountLabel(cardsToFix)}`;
  if (editBatch) return 'Edit batch';
  return retry ? 'Retry import' : `Import ${cardCountLabel(cards)}`;
}

function firstKeyNeedingFix(rows: PreviewRow[]) {
  return rows.find(needsFix)?.key ?? null;
}

function matchesSearch({ question, answer }: PastedCard, term: string) {
  return question.toLowerCase().includes(term) || answer.toLowerCase().includes(term);
}

function cardToImport({ question, answer, explanation }: PreviewRow): CardToImport {
  return explanation?.trim() ? { question, answer, explanation } : { question, answer };
}

type ListItem = { kind: 'card'; row: PreviewRow; number: number } | { kind: 'removed'; removed: RemovedRow[] };

function previewRows(
  rows: PreviewRow[],
  removed: RemovedRow[] | null,
  matching: ReadonlySet<number>,
  inlineKey: number | null,
): ListItem[] {
  if (!rows.length && removed) return [{ kind: 'removed', removed }];
  return rows.flatMap((row, index) =>
    matching.has(row.key) || row.key === inlineKey ? [{ kind: 'card', row, number: index + 1 }] : [],
  );
}

function focusPreviewTarget(
  target: HTMLElement | null,
  dock: RefObject<HTMLDivElement | null>,
  requestFocus: (element: HTMLElement | null) => void,
) {
  requestFocus(target);
  const editor = target?.closest<HTMLElement>('[data-inline-editor]');
  const dockTop = Math.min(dock.current?.getBoundingClientRect().top ?? window.innerHeight, window.innerHeight);
  const reveal = editor && editor.getBoundingClientRect().height + 2 * CLEARANCE <= dockTop ? editor : target;
  scrollClearOfDock(reveal, dock.current);
  const frame = requestAnimationFrame(() => {
    if (document.activeElement === target) scrollClearOfDock(reveal, dock.current);
  });
  return () => cancelAnimationFrame(frame);
}

const CLEARANCE = 8;

/**
 * The browser's focus scroll ignores the floating dock, which grows when it shows a problem, and lines a tall field up
 * by its bottom edge, so the field can end up under the dock or its label above the screen.
 */
function scrollClearOfDock(element: HTMLElement | null, dock: HTMLElement | null) {
  if (!element) return;
  const visibleBottom = Math.min(dock?.getBoundingClientRect().top ?? window.innerHeight, window.innerHeight);
  const distance = scrollClearance(element, 0, visibleBottom);
  if (distance) window.scrollTo({ top: window.scrollY + distance, behavior: 'instant' });
}

function scrollWithinEditor(editor: HTMLElement, element: HTMLElement) {
  if (editor === element) return;
  const { top, bottom } = editor.getBoundingClientRect();
  const distance = scrollClearance(element, top, bottom);
  if (distance) editor.scrollTop += distance;
}

function scrollClearance(element: HTMLElement, visibleTop: number, visibleBottom: number) {
  const labelTop = (labelOf(element) ?? element).getBoundingClientRect().top - CLEARANCE - visibleTop;
  const hiddenBelow = element.getBoundingClientRect().bottom + CLEARANCE - visibleBottom;
  if (labelTop < 0) return labelTop;
  return hiddenBelow > 0 ? Math.min(hiddenBelow, labelTop) : 0;
}

function labelOf(element: HTMLElement) {
  return element instanceof HTMLTextAreaElement ? element.labels?.[0] : undefined;
}

function previewCardPart(
  cardArea: HTMLElement | null,
  { part, key }: { part: 'header' | 'problem' | 'field'; key: number },
) {
  const control = {
    problem: '[aria-invalid="true"]',
    header: ':is([data-preview-heading], button[aria-expanded], button[aria-pressed])',
    field: 'textarea',
  }[part];
  return cardArea?.querySelector<HTMLElement>(`[data-preview-card="${key}"] ${control}`) ?? null;
}

function PreviewCardSearch({ value, onChange }: Readonly<{ value: string; onChange: (value: string) => void }>) {
  const search = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  useTouchFieldVisibility(search);

  function clear() {
    onChange('');
    field.current?.focus();
  }

  return (
    <div ref={search} role="search" aria-label="Search preview cards" className="min-w-32 flex-1">
      <CardSearchField
        ref={field}
        value={value}
        onChange={(event) => onChange(event.currentTarget.value)}
        onClear={clear}
      />
    </div>
  );
}

function EditTextButton({ onClick, disabled }: Readonly<{ onClick: () => void; disabled: boolean }>) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="pressable -ml-2 inline-flex min-h-target items-center gap-2 rounded-full px-2 font-semibold text-accent active:text-accent-strong"
    >
      <ChevronLeft aria-hidden="true" className="size-4 shrink-0" />
      Edit text
    </button>
  );
}

function useImportFeedback({
  rows,
  removed,
  retryImport,
  saving,
  onUndo,
}: Readonly<{
  rows: PreviewRow[];
  removed: RemovedRow[] | null;
  retryImport: boolean;
  saving: boolean;
  onUndo: (batch: RemovedRow[]) => void;
}>) {
  const removedWithCardsLeft = rows.length > 0 && !saving ? removed : null;
  useToastFeedback('info', removedWithCardsLeft && removalTitle(removedWithCardsLeft, 80), {
    identity: removedWithCardsLeft ?? undefined,
    action: removedWithCardsLeft ? { label: 'Undo', focus: true, run: () => onUndo(removedWithCardsLeft) } : undefined,
  });
  useToastFeedback('warning', retryImport ? 'Couldn’t confirm the import.' : null, {
    detail: 'Trying again won’t add the cards twice.',
  });
}

const dockMessage = 'rounded-card border border-line bg-surface px-4 py-3 text-label shadow-raised';

function CapacityStatus({
  available,
  cards,
  onRetry,
}: Readonly<{ available: number; cards: number; onRetry: () => void }>) {
  return (
    <div className="flex flex-wrap items-center gap-x-2">
      <InlineWarning className="max-w-full">
        {available === 0 ? 'Account card limit reached' : `Remove ${cardCountLabel(cards - available)} to import`}
      </InlineWarning>
      <button type="button" onClick={onRetry} className="pressable header-link">
        Retry import
      </button>
    </div>
  );
}

function capacityBelowBatch(state: DeckWriteState, cards: number) {
  if (state.status !== 'failed' || state.reason !== 'card-limit') return null;
  const available = state.availableCards ?? 0;
  return cards > available ? available : null;
}

function ImportProblem({
  state,
  cardCount,
  deckId,
}: Readonly<{ state: DeckWriteState; cardCount: number; deckId: string }>) {
  if (state.status !== 'failed') return null;
  if (state.reason === 'card-limit') {
    const availableCards = capacityBelowBatch(state, cardCount);
    if (availableCards === null) return null;
    const message = reservedCapacityMessage(state.retryAfterSeconds) ?? cardLimitText(availableCards, cardCount);
    return <ImportProblemMessage message={message} />;
  }
  if (state.reason === 'create-conflict') {
    return (
      <ImportProblemMessage message="Your earlier import was saved before these changes. Check the deck before importing again.">
        <NavigationLink to={deckPath(deckId)} className="mt-1 -ml-2">
          Open the deck
        </NavigationLink>
      </ImportProblemMessage>
    );
  }
  if (state.reason === 'unknown') return null;
  return <DeckWriteProblem state={state} />;
}

function DestinationProblem({ destination }: Readonly<{ destination: UnconfirmedDestination }>) {
  if (destination.status === 'loading') {
    return <output className={`${dockMessage} block text-muted`}>Loading the deck…</output>;
  }
  if (destination.status === 'missing') {
    return (
      <ImportProblemMessage message="This deck is no longer in your Library, so these cards can’t be imported. Choose Edit text to copy them." />
    );
  }
  return (
    <ImportProblemMessage
      message={
        destination.unavailable
          ? DECKS_UNAVAILABLE_TEXT
          : 'This deck couldn’t load, so you can’t import yet. Check your connection and try again.'
      }
    >
      <button
        type="button"
        onClick={destination.onRetry}
        disabled={destination.retrying}
        className={`${textButton} mt-1 -ml-2`}
      >
        {destination.retrying ? 'Retrying…' : 'Try again'}
      </button>
    </ImportProblemMessage>
  );
}

function ImportProblemMessage({ message, children }: Readonly<{ message: string; children?: ReactNode }>) {
  return (
    <div role="alert" className="grid min-w-0 justify-items-start">
      <InlineWarning>{message}</InlineWarning>
      {children}
    </div>
  );
}

function cardLimitText(availableCards: number, cardCount: number) {
  if (availableCards === 0) {
    return 'Your account has reached its card limit. Delete cards you no longer need, then import again.';
  }
  const extra = cardCount - availableCards;
  return `Your account has room for ${availableCards} more ${cardNoun(availableCards)}. Remove ${cardCountLabel(extra)} from this import, or delete cards you no longer need.`;
}

function firstProblem(problems: CardProblems, text: ProblemText) {
  if (problems.question) return text.question[problems.question];
  if (problems.answer) return text.answer[problems.answer];
  if (problems.explanation) return text.explanation[problems.explanation];
  return null;
}

function removedMediaText(media: RemovedMedia[]) {
  const image = media.includes('image');
  if (image && media.includes('audio')) return { chip: 'Had an image and audio', note: 'Image and audio removed.' };
  return image ? { chip: 'Had an image', note: 'Image removed.' } : { chip: 'Had audio', note: 'Audio removed.' };
}

type RowSelection = { selected: boolean; tabStop: boolean; keysHintId: string };
type CardRowProps = {
  row: PreviewRow;
  number: number;
  selection?: RowSelection;
  besideText: boolean;
  highlighted: boolean;
  onOpen: () => void;
};

function CardRow({ row, number, selection, besideText, highlighted, onOpen }: Readonly<CardRowProps>) {
  const numberId = useId();
  const questionId = useId();
  const problemId = useId();
  const mediaId = useId();
  const problem = firstProblem(cardProblems(row), ROW_PROBLEM_TEXT);
  const nameParts = [numberId, questionId, problem && problemId, row.removedMedia && mediaId].filter(Boolean);
  const selectsForPane = selection !== undefined;
  return (
    <li data-preview-card={row.key} className="grid min-w-0">
      <ContentListRow
        indicator={selectsForPane || besideText ? undefined : 'expand'}
        highlighted={besideText && highlighted}
        data-card-row={selectsForPane || undefined}
        data-card-hold={row.key}
        aria-expanded={selectsForPane ? undefined : false}
        aria-pressed={selection?.selected}
        tabIndex={selection && !selection.tabStop ? -1 : undefined}
        aria-describedby={selection?.tabStop ? selection.keysHintId : undefined}
        aria-labelledby={nameParts.join(' ')}
        onClick={onOpen}
        onKeyDown={selectsForPane ? moveRowSelection : undefined}
        className="list-row w-full grid-cols-[minmax(0,1fr)_auto] py-3 @max-[16rem]/preview:grid-cols-1"
      >
        <span className="min-w-0">
          <span id={numberId} className="sr-only">
            Card {number},
          </span>
          <span
            id={questionId}
            className={`${cardListQuestion} @max-[16rem]/preview:line-clamp-4 ${row.question.trim() ? '' : 'text-muted'}`}
          >
            {row.question.trim() || 'No question'}
          </span>
          {problem && (
            <InlineWarning id={problemId} className="mt-1">
              {problem}
            </InlineWarning>
          )}
          {row.removedMedia && <RemovedMediaChip id={mediaId} media={row.removedMedia} />}
        </span>
      </ContentListRow>
    </li>
  );
}

function RemovedMediaIcon({ media }: Readonly<{ media: RemovedMedia[] }>) {
  const Icon = media.includes('image') ? ImageOff : VolumeX;
  return <Icon aria-hidden="true" className="mt-[0.15em] size-4 shrink-0" />;
}

function RemovedMediaChip({ id, media }: Readonly<{ id: string; media: RemovedMedia[] }>) {
  return (
    <span
      id={id}
      className="mt-2 flex w-fit max-w-full items-start gap-1 rounded-full bg-subtle py-0.5 pr-3 pl-2 text-caption font-semibold text-muted"
    >
      <RemovedMediaIcon media={media} />
      {removedMediaText(media).chip}
    </span>
  );
}

type CardEditorProps = {
  row: PreviewRow;
  number: number;
  cardCount: number;
  /** Missing in the side pane, which always shows a card. */
  onClose?: () => void;
  onChange: (change: Partial<PastedCard>) => void;
  onRemove: () => void;
};

function PaneCardEditor({
  previewPane,
  ...props
}: CardEditorProps & { previewPane: RefObject<HTMLDivElement | null> }) {
  const fields = useRef<HTMLElement>(null);
  useTouchFieldVisibility(fields, 'pane', previewPane);
  return (
    <section
      ref={fields}
      aria-label="Selected card"
      data-preview-card={props.row.key}
      className="paste-preview-fields grid min-h-0 min-w-0 overflow-y-auto px-5 pt-5 @min-[60rem]:px-8"
    >
      <CardEditor {...props} />
    </section>
  );
}

function InlineCardEditor({ dock, ...props }: CardEditorProps & { dock: RefObject<HTMLDivElement | null> }) {
  const editor = useRef<HTMLLIElement>(null);
  const keyboard = useSoftwareKeyboard(editor);
  useFocusWithoutPageScroll(editor);
  const previousPin = useRef(false);
  const height = keyboard?.height;

  useLayoutEffect(() => {
    const card = editor.current;
    if (!card) return;
    const focused = document.activeElement;
    const target =
      focused instanceof HTMLElement && focused !== card && card.contains(focused) ? focused : card.firstElementChild;
    if (target instanceof HTMLElement) {
      if (height !== undefined) scrollWithinEditor(card, target);
      else if (previousPin.current) scrollClearOfDock(target, dock.current);
    }
    previousPin.current = height !== undefined;
  }, [dock, height]);

  return (
    <li
      ref={editor}
      tabIndex={-1}
      data-preview-card={props.row.key}
      data-inline-editor=""
      data-keyboard-edit={keyboard ? '' : undefined}
      className="content-row-selected min-w-0 px-3.5 py-4 [--row-rail-center:1.625rem]"
      style={keyboard ? { top: keyboard.top + CLEARANCE, maxHeight: keyboard.height - 2 * CLEARANCE } : undefined}
      onFocus={keyboard ? (event) => scrollWithinEditor(event.currentTarget, event.target) : undefined}
    >
      <CardEditor {...props} />
    </li>
  );
}

const editorActionSize = `${confirmationChoiceButton} max-sm:flex-[1_1_7rem]`;

function CardEditor({ row, number, cardCount, onClose, onChange, onRemove }: Readonly<CardEditorProps>) {
  const problems = cardProblems(row);
  // Kept while the card is open, so the field stays put as text moves out of a long answer.
  const [explanationShown] = useState(() => row.explanation !== undefined || problems.answer === 'too-long');
  const position = `Card ${number} of ${cardCount}`;
  return (
    <>
      <h2 data-preview-heading="" tabIndex={-1} className="mb-4 text-label font-bold text-muted">
        {position}
      </h2>
      <div className="grid gap-4">
        {row.removedMedia && (
          <p className="flex items-start gap-2 rounded-inset bg-subtle px-3 py-3 text-label text-ink">
            <RemovedMediaIcon media={row.removedMedia} />
            {removedMediaText(row.removedMedia).note} Check that the card still makes sense.
          </p>
        )}
        <TextField
          label="Question"
          growWithText
          rows={2}
          value={row.question}
          maxLength={CARD_FIELD_MAX_LENGTH.question}
          error={problems.question && FIELD_PROBLEM_TEXT.question[problems.question]}
          errorPlacement="above"
          onChange={(question) => onChange({ question })}
        />
        <div className="paste-preview-answer">
          <TextField
            label="Answer"
            growWithText
            rows={2}
            nearLimitNote={explanationShown && !problems.answer ? 'Move extra details to Explanation.' : undefined}
            value={row.answer}
            maxLength={CARD_FIELD_MAX_LENGTH.answer}
            error={problems.answer && FIELD_PROBLEM_TEXT.answer[problems.answer]}
            errorPlacement="above"
            onChange={(answer) => onChange({ answer })}
          />
        </div>
        {explanationShown && (
          <TextField
            label="Explanation"
            note="Optional"
            growWithText
            rows={3}
            optional
            value={row.explanation ?? ''}
            maxLength={CARD_FIELD_MAX_LENGTH.explanation}
            error={problems.explanation && FIELD_PROBLEM_TEXT.explanation[problems.explanation]}
            errorPlacement="above"
            onChange={(explanation) => onChange({ explanation })}
          />
        )}
      </div>
      <div className="mt-4 flex flex-wrap justify-end gap-3 border-t border-line pt-4">
        <button
          type="button"
          onClick={onRemove}
          className={`${destructiveGlassOutlineButton} ${onClose ? editorActionSize : ''}`}
        >
          Remove
        </button>
        {onClose && (
          <button type="button" onClick={onClose} className={`${accentSecondaryButton} ${editorActionSize}`}>
            Done
          </button>
        )}
      </div>
    </>
  );
}

function removalTitle(removed: RemovedRow[], questionLimit = Infinity) {
  const question = removed[0].row.question.trim() || 'Card without a question';
  if (removed.length === 1 && question.length <= questionLimit) return `Removed “${question}”`;
  return `Removed ${cardCountLabel(removed.length)}`;
}

type RemovedPlaceholderProps = {
  removed: RemovedRow[];
  undoRef: Ref<HTMLButtonElement>;
  onUndo: () => void;
  onEditText: () => void;
};

function RemovedPlaceholder({ removed, undoRef, onUndo, onEditText }: Readonly<RemovedPlaceholderProps>) {
  return (
    <MessageCard
      as="li"
      icon={Layers}
      title="No cards left to import"
      actions={
        <>
          <button type="button" onClick={onEditText} className={textButton}>
            Edit text
          </button>
          <button ref={undoRef} type="button" onClick={onUndo} className={accentSecondaryButton}>
            <Undo2 aria-hidden="true" className="size-5 shrink-0" />
            Undo
          </button>
        </>
      }
    >
      {removalTitle(removed)}
    </MessageCard>
  );
}
