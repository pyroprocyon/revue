import {
  type ComponentProps,
  useContext,
  useEffect,
  useRef,
  useState,
  type FunctionComponent,
  type MouseEvent,
  type ReactNode,
} from 'react';
import { randomUuid } from '../../../shared/randomUuid';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { toast } from '../../../shared/ui/toast';
import { useRepeatedTapGuard } from '../../../shared/ui/useRepeatedTapGuard';
import {
  canAddExam,
  newExamDraft,
  nearestExamHasNothingDue,
  showsExams,
  nextExams,
  type ExamDraft,
  type ExamOverview,
} from '../application/exams';
import { AddExamCard, examCard, ExamCountdown, ExamFacts, hasStudyFacts } from './ExamCountdown';
import type { ExamDialogsProps, ExamView } from './ExamDialogs';
import { laterRow, PauseDecks } from './ExamResultPrompt';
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
  answeredToday,
  pauseQuestion,
  countdown,
}: Readonly<{ question: ReactNode; answeredToday: boolean; pauseQuestion: ReactNode; countdown: ReactNode }>) {
  if (!question && !pauseQuestion && !countdown) return null;
  return (
    <div className={`@container ${examCard}`}>
      {question}
      {question && pauseQuestion && !answeredToday && line}
      {pauseQuestion && <div className={answeredToday ? laterRow : undefined}>{pauseQuestion}</div>}
      {(question || pauseQuestion) && countdown && line}
      {countdown}
    </div>
  );
}

function factsBesidePath(facts: ComponentProps<typeof ExamFacts>) {
  return facts.nothingDueToday || hasStudyFacts(facts.facts) ? <ExamFacts {...facts} /> : null;
}

const loadExamDialogs = () => import('./ExamDialogs').then(({ ExamDialogs }) => ExamDialogs);

/** Stays mounted without a card to show, because the last deck can disappear while the form is open. */
export function TodayExams({
  username,
  overview,
  topicsToday,
  path,
  largeText,
  holdsColumn,
}: Readonly<{
  username: string;
  overview: ExamOverview;
  topicsToday: readonly TodayTopic[];
  path: Pick<TodayPathProps, 'days' | 'dueCards'> | null;
  largeText: boolean;
  holdsColumn: boolean;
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
  const tapGuard = useRepeatedTapGuard(
    [
      prompt && [prompt.kind, prompt.exam.id, result.said(prompt.exam), prompt.exam.result?.feel].join(' '),
      pause?.exam.id,
    ].join(' '),
  );
  const dueCards: DueCards = new Map(topicsToday.map((topic) => [topic.id, isNewTopic(topic) ? 0 : topic.dueCards]));
  const pauseQuestion = pause && (
    <PauseDecks
      key={pause.exam.id}
      examName={pause.isUnderItsAnswer ? undefined : pause.exam.name}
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
  const addExam = canAddExam(overview) ? openOnClick({ kind: 'new', back: null }) : undefined;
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
  return (
    <>
      {path && (
        <TodayPath
          {...path}
          largeText={largeText}
          exam={nearestExam && { exam: nearestExam, sameDay, today: overview.today }}
          onOpenExam={nearestExam ? openList : addExam}
          examButton={examOnPath}
        />
      )}
      <div ref={area} className="today-status" data-holds-column={holdsColumn || undefined} {...tapGuard}>
        {prompt || nearestExam ? (
          <ExamCard
            question={
              prompt && (
                <TodayExamQuestion
                  prompt={prompt}
                  today={overview.today}
                  examAhead={nearestExam !== undefined}
                  result={result}
                  openView={openOnClick}
                  onAddExam={addExam}
                />
              )
            }
            answeredToday={prompt?.kind === 'savedToday'}
            pauseQuestion={pauseQuestion}
            countdown={countdown}
          />
        ) : (
          <AddExamCard
            question={pauseQuestion}
            onAdd={pathShowsExam ? undefined : addExam}
            onOpenList={exams.length > 0 ? openList : undefined}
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
