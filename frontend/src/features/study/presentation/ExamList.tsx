import { ChevronRight, Plus, Search } from 'lucide-react';
import { useId, useLayoutEffect, useRef, type RefObject } from 'react';
import { glassIconButton, secondaryButton, textButton } from '../../../shared/ui/buttonStyles';
import { DeckActionCloseButton, DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { IconButton } from '../../../shared/ui/IconButton';
import { SearchField } from '../../../shared/ui/SearchField';
import { SegmentedChoice, segmentedControl, segmentedOption } from '../../../shared/ui/SegmentedChoice';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { canAddExam, pastExams, upcomingExams, type Exam, type ExamOverview } from '../application/exams';
import { ExamDaysLeft } from './ExamDaysLeft';
import { examDayAndTypeText, examListTitle, examMonthText, examResultText } from './examPresentation';

export type ExamListPart = 'upcoming' | 'past';

/** An open search of every test, and where the list was before it, so Cancel returns there. */
type ExamSearch = Readonly<{ text: string; openedAt: number }>;

/** Where the list was, so a sheet opened from it returns to the same part, search, scroll position and test. */
export type ExamListView = Readonly<{
  kind: 'list';
  showing?: ExamListPart;
  search?: ExamSearch;
  returnTo?: Readonly<{ scrollTop: number; focusOn?: Readonly<{ examId: string }> | 'search button' }>;
}>;

/** The same limit as Choose decks: a search and months help once the tests no longer fit a phone screen. */
const MAX_WITHOUT_SEARCH = 6;
/** A list this short fits, so the whole sheet stays free to be dragged down to close it. */
const MAX_WITHOUT_OWN_SCROLL = 3;
const searchLabel = 'Search quizzes and exams';
const switchChoice = `pressable flex-wrap ${segmentedOption}`;

/** A server from before results leaves out `result`, and its past exams open the form as they did then. */
export function hasResultSheet(exam: Exam) {
  return exam.daysLeft < 0 && exam.result !== undefined;
}

/** The part the learner chose can empty while the list is open, such as at midnight on the day of the last test ahead. */
function shownPart({ showing }: ExamListView, upcoming: readonly Exam[], past: readonly Exam[]): ExamListPart {
  if (past.length === 0) return 'upcoming';
  if (upcoming.length === 0) return 'past';
  return showing ?? 'upcoming';
}

export function ExamList({
  overview,
  view,
  onViewChange,
  onOpen,
  onAdd,
  onClose,
}: Readonly<{
  overview: ExamOverview;
  view: ExamListView;
  onViewChange: (view: ExamListView) => void;
  onOpen: (exam: Exam, back: ExamListView) => void;
  onAdd: (back: ExamListView) => void;
  onClose: () => void;
}>) {
  const headingId = useId();
  const listArea = useRef<HTMLDivElement>(null);
  const searchField = useRef<HTMLInputElement>(null);
  const searchButton = useRef<HTMLButtonElement>(null);
  const { returnTo } = view;
  const upcoming = upcomingExams(overview.exams);
  const past = pastExams(overview.exams);
  const showing = shownPart(view, upcoming, past);
  const shown = showing === 'past' ? past : upcoming;
  const searchable = overview.exams.length > MAX_WITHOUT_SEARCH;
  const { search } = view;
  const searching = search !== undefined;
  const typed = search?.text.trim() ?? '';
  const hasBoth = upcoming.length > 0 && past.length > 0;
  const fillsSheet = searching || shown.length > MAX_WITHOUT_SEARCH;
  const hasOwnScroll = searching || shown.length > MAX_WITHOUT_OWN_SCROLL;

  // DeckActionModal is a child, so its own layout effect has already opened the sheet and focused Close or Cancel.
  useLayoutEffect(() => {
    const area = scrollingPart(listArea);
    if (!area) return;
    if (returnTo) {
      area.scrollTop = returnTo.scrollTop;
      const { focusOn } = returnTo;
      const target = focusOn === 'search button' ? searchButton.current : findRow(area, focusOn?.examId);
      const start = area.closest('dialog')?.querySelector<HTMLElement>('[data-deck-dialog-focus]');
      (target ?? start)?.focus({ preventScroll: true });
    } else if (searching && searchField.current) {
      searchField.current.focus({ preventScroll: true });
      // With large text the field scrolls with the list, so it opens above the part being read.
      if (searchField.current.getBoundingClientRect().top < area.getBoundingClientRect().top) area.scrollTop = 0;
    }
  }, [returnTo, searching]);

  function markScrolled() {
    listArea.current?.toggleAttribute('data-scrolled', listArea.current.scrollTop > 0);
  }

  // A shorter list can move back to its top without a scroll event.
  useLayoutEffect(markScrolled);

  const scrollTop = () => scrollingPart(listArea)?.scrollTop ?? 0;

  function openExam(exam: Exam) {
    onOpen(exam, { ...view, returnTo: { scrollTop: scrollTop(), focusOn: { examId: exam.id } } });
  }

  function openSearch() {
    onViewChange({ ...view, search: { text: '', openedAt: scrollTop() }, returnTo: undefined });
  }

  function changeSearch(text: string) {
    if (!search) return;
    onViewChange({ ...view, search: { ...search, text } });
    const area = scrollingPart(listArea);
    if (area) area.scrollTop = 0;
  }

  function cancelSearch() {
    const returnTo = { scrollTop: search?.openedAt ?? 0, focusOn: 'search button' } as const;
    onViewChange({ ...view, search: undefined, returnTo });
  }

  const rows = { today: overview.today, onOpen: openExam };
  const upcomingMatches = matching(upcoming, typed);
  const pastMatches = matching(past, typed);
  return (
    <DeckActionModal
      headingId={headingId}
      view="exams"
      onBack={searching ? cancelSearch : onClose}
      onCloseGesture={onClose}
    >
      {searching ? (
        <h2 id={headingId} className="sr-only">
          {examListTitle}
        </h2>
      ) : (
        <header className="mb-2 flex items-center justify-between gap-2">
          <h2 id={headingId} className="exam-list-title min-w-0 text-section font-bold tracking-tight wrap-anywhere">
            {examListTitle}
          </h2>
          <div className="flex shrink-0 gap-2">
            {searchable && (
              <IconButton ref={searchButton} label={searchLabel} onClick={openSearch} className={glassIconButton}>
                <Search aria-hidden="true" className="size-[min(1.25rem,24px)]" />
              </IconButton>
            )}
            <DeckActionCloseButton label="Close" onClose={onClose} />
          </div>
        </header>
      )}
      <div
        ref={listArea}
        className={`exam-list ${hasOwnScroll ? 'exam-list-scroll' : ''}`}
        data-fills-sheet={fillsSheet || undefined}
        onScroll={markScrolled}
      >
        {search && (
          <ListSearch field={searchField} text={search.text} onChange={changeSearch} onCancel={cancelSearch} />
        )}
        {hasBoth && !typed && (
          <ListSwitch
            showing={showing}
            upcoming={upcoming.length}
            past={past.length}
            onChange={(part) => onViewChange({ kind: 'list', showing: part })}
          />
        )}
        <output className="block text-label wrap-anywhere text-muted empty:hidden not-empty:mb-3">
          {typed && matchText(upcomingMatches.length + pastMatches.length, typed)}
        </output>
        {typed && (
          <>
            <Months exams={upcomingMatches} part={hasBoth ? 'Upcoming' : undefined} {...rows} />
            <Months exams={pastMatches} part={hasBoth ? 'Past' : undefined} {...rows} />
          </>
        )}
        {!typed && (showing === 'past' || shown.length > MAX_WITHOUT_SEARCH) && <Months exams={shown} {...rows} />}
        {!typed && showing === 'upcoming' && shown.length > 0 && shown.length <= MAX_WITHOUT_SEARCH && (
          <ExamRows labelledBy={headingId} exams={shown} {...rows} />
        )}
        {canAddExam(overview) && (
          <div className="pinned-sheet-actions grid sm:flex sm:justify-end">
            <button
              type="button"
              className={secondaryButton}
              onClick={() => onAdd({ ...view, returnTo: { scrollTop: scrollTop() } })}
            >
              <Plus aria-hidden="true" className="size-5 shrink-0" />
              Add a quiz or exam
            </button>
          </div>
        )}
      </div>
    </DeckActionModal>
  );
}

/** A long list scrolls under the title. A short one scrolls with the whole sheet when large text makes it too tall. */
function scrollingPart(listArea: RefObject<HTMLElement | null>) {
  return listArea.current?.closest<HTMLElement>('.exam-list-scroll, dialog');
}

function findRow(area: HTMLElement, examId: string | undefined) {
  return [...area.querySelectorAll<HTMLElement>('[data-exam-id]')].find((row) => row.dataset.examId === examId);
}

function ListSearch({
  field,
  text,
  onChange,
  onCancel,
}: Readonly<{
  field: RefObject<HTMLInputElement | null>;
  text: string;
  onChange: (text: string) => void;
  onCancel: () => void;
}>) {
  function clear() {
    onChange('');
    field.current?.focus({ preventScroll: true });
  }

  return (
    <div className="exam-list-search">
      <SearchField
        ref={field}
        label={searchLabel}
        clearLabel="Clear search"
        placeholder={searchLabel}
        enterKeyHint="search"
        containerClassName="min-w-0 flex-[1_1_12rem]"
        value={text}
        onChange={(event) => onChange(event.target.value)}
        onClear={clear}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || event.nativeEvent.isComposing || !text) return;
          event.preventDefault();
          clear();
        }}
      />
      <button
        type="button"
        className={`${textButton} -me-2 sm:me-0`}
        data-deck-dialog-focus=""
        // Leaving the field closes the phone keyboard, and the list would move from under this tap.
        onPointerDown={(event) => event.preventDefault()}
        onClick={onCancel}
      >
        Cancel
      </button>
    </div>
  );
}

function ListSwitch({
  showing,
  upcoming,
  past,
  onChange,
}: Readonly<{ showing: ExamListPart; upcoming: number; past: number; onChange: (part: ExamListPart) => void }>) {
  const frame = useRef<HTMLFieldSetElement>(null);
  useActionFrame(frame);
  return (
    <fieldset
      ref={frame}
      className={`${segmentedControl} mb-4 grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))] sm:max-w-[22rem]`}
    >
      <legend className="sr-only">Show</legend>
      <SegmentedChoice className={switchChoice} selected={showing === 'upcoming'} onClick={() => onChange('upcoming')}>
        <span>Upcoming</span> <span className="collection-count">{upcoming}</span>
      </SegmentedChoice>
      <SegmentedChoice className={switchChoice} selected={showing === 'past'} onClick={() => onChange('past')}>
        <span>Past</span> <span className="collection-count">{past}</span>
      </SegmentedChoice>
    </fieldset>
  );
}

function matching(exams: readonly Exam[], typed: string) {
  const term = typed.toLocaleLowerCase();
  return exams.filter(({ name }) => name.toLocaleLowerCase().includes(term));
}

function matchText(count: number, typed: string) {
  if (count === 0) return `No quizzes or exams match “${typed}”.`;
  return count === 1 ? '1 test matches' : `${count} tests match`;
}

type RowsProps = Readonly<{ exams: readonly Exam[]; today: string; onOpen: (exam: Exam) => void }>;

/** `part` tells the learner which side of today a month is on, because one month can hold tests of both. */
function Months({ exams, part, today, onOpen }: RowsProps & Readonly<{ part?: 'Upcoming' | 'Past' }>) {
  return months(exams).map((month) => (
    <MonthOfExams key={month[0].date.slice(0, 7)} exams={month} part={part} today={today} onOpen={onOpen} />
  ));
}

/** Splits exams that are already in date order into calendar months, keeping their order. */
function months(exams: readonly Exam[]) {
  const groups: Exam[][] = [];
  for (const exam of exams) {
    const last = groups.at(-1);
    if (last?.[0].date.slice(0, 7) === exam.date.slice(0, 7)) last.push(exam);
    else groups.push([exam]);
  }
  return groups;
}

function MonthOfExams({ exams, part, today, onOpen }: RowsProps & Readonly<{ part?: string }>) {
  const headingId = useId();
  const month = examMonthText(exams[0].date);
  return (
    <section className="not-last:mb-5">
      <h3 id={headingId} className="exam-list-month text-label font-semibold text-muted">
        {part ? `${part} · ${month}` : month}
      </h3>
      <ExamRows labelledBy={headingId} exams={exams} today={today} onOpen={onOpen} />
    </section>
  );
}

function ExamRows({ labelledBy, exams, today, onOpen }: RowsProps & Readonly<{ labelledBy: string }>) {
  return (
    <ul aria-labelledby={labelledBy} className="action-group mt-0! divide-y divide-line">
      {exams.map((exam) => {
        const past = exam.daysLeft < 0;
        return (
          <li key={exam.id}>
            <button
              type="button"
              className="action-row list-row-two-line"
              data-exam-id={exam.id}
              onClick={() => onOpen(exam)}
            >
              <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 @min-[32rem]/exam-list:flex-nowrap @min-[32rem]/exam-list:gap-x-6">
                <span className="grid min-w-0 gap-0.5">
                  <span className={`wrap-anywhere ${past ? 'text-muted' : ''}`}>{exam.name}</span>
                  <span className="text-label font-normal text-muted">{examDayAndTypeText(exam, today)}</span>
                </span>
                {hasResultSheet(exam) && <PastResult exam={exam} />}
                {!past && (
                  <span className="@min-[32rem]/exam-list:shrink-0 text-label font-normal text-muted">
                    <ExamDaysLeft daysLeft={exam.daysLeft} />
                  </span>
                )}
              </span>
              <ChevronRight aria-hidden="true" className="size-[min(1.25rem,20px)] shrink-0 text-muted" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PastResult({ exam }: Readonly<{ exam: Exam }>) {
  if (!exam.result)
    return (
      <span className="@min-[32rem]/exam-list:shrink-0 text-label font-semibold text-accent">Add your result</span>
    );
  return (
    <span className="@min-[32rem]/exam-list:shrink-0 text-label font-normal text-ink tabular-nums">
      {examResultText(exam.result)}
    </span>
  );
}
