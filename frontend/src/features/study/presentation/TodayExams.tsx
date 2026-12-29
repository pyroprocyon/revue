import {
  type ComponentProps,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FunctionComponent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { randomUuid } from '../../../shared/randomUuid';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { toast } from '../../../shared/ui/toast';
import {
  canAddExam,
  newExamDraft,
  nearestExamHasNothingDue,
  showsExams,
  nextExams,
  todayExamPrompt,
  type ExamDraft,
  type ExamOverview,
} from '../application/exams';
import { rememberExamCard } from './examCardMemory';
import { examCard, ExamCountdown, ExamEntryRow, ExamFacts, hasStudyFacts, type ExamEntry } from './ExamCountdown';
import type { ExamDialogsProps, ExamView } from './ExamDialogs';
import { examEntryText } from './examPresentation';
import { PauseDecks } from './ExamResultPrompt';
import type { DueCards } from './pausePresentation';
import { isNewTopic, type TodayTopic } from './reviewPresentation';
import { TodayPath, type TodayPathProps } from './TodayPath';
import { TodayExamQuestion, usePauseQuestion, useTodayExamResult, type CardFocus } from './TodayExamQuestion';

/** The close button comes first in a question, so its heading takes focus. The other cards have no heading. */
function cardStart(card: HTMLElement | null, examOnPath: HTMLElement | null) {
  return (
    card?.querySelector('h2') ??
    card?.querySelector('button') ??
    examOnPath ??
    document.querySelector<HTMLElement>('main h1')
  );
}

const line = <div className="mx-1 mt-3 mb-2 border-t border-line sm:mx-2" />;

function ExamCard({
  question,
  pauseQuestion,
  ahead,
}: Readonly<{ question: ReactNode; pauseQuestion: ReactNode; ahead: ReactNode }>) {
  if (!question && !pauseQuestion && !ahead) return null;
  return (
    <div className={`@container ${examCard}`}>
      {question}
      {question && pauseQuestion && line}
      {pauseQuestion}
      {(question || pauseQuestion) && ahead && line}
      {ahead}
    </div>
  );
}

function factsBesidePath(facts: ComponentProps<typeof ExamFacts>) {
  return facts.nothingDueToday || hasStudyFacts(facts.facts) ? <ExamFacts {...facts} /> : null;
}

function examEntry(overview: ExamOverview, openView: (view: ExamView) => ExamEntry['onOpen']): ExamEntry | undefined {
  const text = examEntryText(overview.exams.length > 0, canAddExam(overview));
  return text && { ...text, onOpen: openView(text.opens === 'list' ? { kind: 'list' } : { kind: 'new', back: null }) };
}

const loadExamDialogs = () => import('./ExamDialogs').then(({ ExamDialogs }) => ExamDialogs);

/** Stays mounted without a card to show, because the last deck can disappear while the form is open. */
export function TodayExams({
  username,
  overview,
  topicsToday,
  path,
  largeText,
  asksAndCounts,
  onQuestionChange,
}: Readonly<{
  username: string;
  overview: ExamOverview;
  topicsToday: readonly TodayTopic[];
  path: Omit<TodayPathProps, 'largeText' | 'examsLoading' | 'exam' | 'entry' | 'examButton'> | null;
  largeText: boolean;
  /** False for exams read before a new day or a change. The path can still show the next one, but the card would be wrong. */
  asksAndCounts: boolean;
  /** Hiding a question can move the review card under the pointer, so Today guards itself against a second tap. */
  onQuestionChange: (shown: string) => void;
}>) {
  const { exams, choices, nearest } = overview;
  const [Dialogs, setDialogs] = useState<FunctionComponent<ExamDialogsProps>>();
  const [view, setView] = useState<ExamView | null>(null);
  const [unsavedExam, setUnsavedExam] = useState<ExamDraft>();
  const area = useRef<HTMLDivElement>(null);
  const examOnPath = useRef<HTMLButtonElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);

  const showsCard = showsExams(overview);
  useEffect(() => {
    if (!showsCard) return;
    // Started any sooner, this download delayed Today's text font by 0.6 seconds on a 3G connection.
    void (document.fonts?.ready ?? Promise.resolve()).then(loadExamDialogs).catch(() => {
      // Opening an exam tries again and reports a failed download.
    });
  }, [showsCard]);

  const closed = view === null;
  useEffect(() => {
    if (!closed || !opener.current) return;
    const target = opener.current.isConnected ? opener.current : cardStart(area.current, examOnPath.current);
    opener.current = null;
    requestFocus(target);
  }, [closed, requestFocus]);

  const [cardFocus, setCardFocus] = useState<CardFocus>();
  useEffect(() => {
    if (!cardFocus || (cardFocus.onlyIfLost && document.activeElement !== document.body)) return;
    requestFocus(cardStart(area.current, examOnPath.current));
  }, [cardFocus, requestFocus]);
  const result = useTodayExamResult(username, overview, setCardFocus);

  /** A save whose answer was lost leaves its draft behind. Reusing that draft would replace the exam it saved. */
  function show(next: ExamView | null) {
    if (next?.kind === 'new' && exams.some((exam) => exam.id === unsavedExam?.id)) setUnsavedExam(undefined);
    setView(next);
  }

  async function open(next: ExamView, button: HTMLButtonElement) {
    try {
      const component = await loadExamDialogs();
      opener.current = button;
      setDialogs(() => component);
      show(next);
    } catch {
      toast.show({
        tone: 'error',
        title: 'Your quizzes and exams couldn’t open. Check your connection and try again.',
      });
    }
  }

  function openOnClick(next: ExamView) {
    return (event: MouseEvent<HTMLButtonElement>) => void open(next, event.currentTarget);
  }

  const { prompt } = result;
  const pause = usePauseQuestion(username, overview, prompt, setCardFocus);
  const shownQuestion = [
    asksAndCounts &&
      prompt &&
      [
        prompt.kind,
        prompt.exam.id,
        result.said(prompt.exam),
        prompt.exam.result?.feel,
        result.changing(prompt.exam),
      ].join(' '),
    asksAndCounts && pause?.exam.id,
  ]
    .filter(Boolean)
    .join(' ');
  useLayoutEffect(() => onQuestionChange(shownQuestion), [onQuestionChange, shownQuestion]);
  const dueCards: DueCards = new Map(topicsToday.map((topic) => [topic.id, isNewTopic(topic) ? 0 : topic.dueCards]));
  const pauseQuestion = pause && (
    <PauseDecks
      key={pause.exam.id}
      examName={pause.exam.name}
      decks={pause.decks}
      dueCards={dueCards}
      failed={pause.failed}
      onKeep={pause.keepAll}
      onPause={pause.pauseAll}
      onChoose={openOnClick({ kind: 'pause', saved: pause.exam, back: null })}
    />
  );
  const [nearestExam, ...sameDay] = nextExams(exams);
  const openList = openOnClick({ kind: 'list' });
  const entry = examEntry(overview, openOnClick);
  const pathShowsExam = path !== null && !largeText;
  const nothingDue = nearestExamHasNothingDue(overview, topicsToday);
  const facts = nearestExam && nearest && { exam: nearestExam, sameDay, facts: nearest };
  const countdown =
    facts &&
    (pathShowsExam ? (
      factsBesidePath({ ...facts, nothingDueToday: nothingDue && path.dueCards > 0 })
    ) : (
      <ExamCountdown {...facts} today={overview.today} nothingDueToday={nothingDue} onOpen={openList} />
    ));
  const entryRow = entry && !nearestExam && !pathShowsExam && <ExamEntryRow entry={entry} />;
  const promptNextVisit = todayExamPrompt(overview);
  const showsCardNextVisit = Boolean(promptNextVisit || pauseQuestion || countdown || entryRow);
  useEffect(() => {
    if (asksAndCounts) rememberExamCard(username, showsCardNextVisit);
  }, [username, asksAndCounts, showsCardNextVisit]);
  return (
    <>
      {path && (
        <TodayPath
          {...path}
          largeText={largeText}
          exam={nearestExam && { exam: nearestExam, sameDay, today: overview.today }}
          entry={entry}
          examButton={examOnPath}
        />
      )}
      <div
        ref={area}
        className="today-status"
        data-holds-column={(!asksAndCounts && path !== null && !path.hasRoomBelow) || undefined}
      >
        {asksAndCounts && (
          <ExamCard
            question={
              prompt && (
                <TodayExamQuestion prompt={prompt} today={overview.today} result={result} openView={openOnClick} />
              )
            }
            pauseQuestion={pauseQuestion}
            ahead={countdown ?? entryRow}
          />
        )}
      </div>
      {view && Dialogs && (
        <Dialogs
          username={username}
          overview={overview}
          dueCards={dueCards}
          view={view}
          onViewChange={show}
          newExam={unsavedExam ?? newExamDraft(randomUuid(), choices)}
          onNewExamChange={setUnsavedExam}
        />
      )}
    </>
  );
}
