import { useContext, useEffect, useRef, useState, type FunctionComponent, type MouseEvent } from 'react';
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
import { AddExamCard, examCard, ExamCountdown } from './ExamCountdown';
import type { ExamDialogsProps, ExamView } from './ExamDialogs';
import { laterRow, PauseDecks } from './ExamResultPrompt';
import type { DueCards } from './pausePresentation';
import { isNewTopic, type TodayTopic } from './reviewPresentation';
import { TodayExamQuestion, usePauseQuestion, useTodayExamResult, type CardFocus } from './TodayExamQuestion';

/** The close button comes first in a question, so its heading takes focus. The other cards have no heading. */
function cardStart(card: HTMLElement | null) {
  return card?.querySelector('h2') ?? card?.querySelector('button') ?? document.querySelector<HTMLElement>('main h1');
}

const line = <div className="mx-1 mt-3 mb-2 border-t border-line sm:mx-2" />;

const loadExamDialogs = () => import('./ExamDialogs').then(({ ExamDialogs }) => ExamDialogs);

/** Stays mounted without a card to show, because the last deck can disappear while the form is open. */
export function TodayExams({
  username,
  overview,
  topicsToday,
}: Readonly<{ username: string; overview: ExamOverview; topicsToday: readonly TodayTopic[] }>) {
  const { exams, choices, nearest } = overview;
  const [Dialogs, setDialogs] = useState<FunctionComponent<ExamDialogsProps>>();
  const [view, setView] = useState<ExamView | null>(null);
  const [unsavedExam, setUnsavedExam] = useState<ExamDraft>();
  const area = useRef<HTMLDivElement>(null);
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
    const target = opener.current.isConnected ? opener.current : cardStart(area.current);
    opener.current = null;
    requestFocus(target);
  }, [closed, requestFocus]);

  const [cardFocus, setCardFocus] = useState<CardFocus>();
  useEffect(() => {
    if (!cardFocus || (cardFocus.onlyIfLost && document.activeElement !== document.body)) return;
    requestFocus(cardStart(area.current));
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
  const countdown = nearestExam && nearest && (
    <ExamCountdown
      exam={nearestExam}
      sameDay={sameDay}
      today={overview.today}
      facts={nearest}
      nothingDueToday={nearestExamHasNothingDue(overview, topicsToday)}
      onOpen={openList}
    />
  );
  return (
    <>
      {(prompt || countdown) && (
        <div ref={area} className={`@container ${examCard}`} {...tapGuard}>
          {prompt && (
            <TodayExamQuestion
              prompt={prompt}
              today={overview.today}
              examAhead={nearestExam !== undefined}
              result={result}
              openView={openOnClick}
              onAddExam={addExam}
            />
          )}
          {pauseQuestion && prompt?.kind === 'savedToday' && <div className={laterRow}>{pauseQuestion}</div>}
          {pauseQuestion && prompt?.kind !== 'savedToday' && (
            <>
              {prompt && line}
              {pauseQuestion}
            </>
          )}
          {(prompt || pauseQuestion) && countdown && line}
          {countdown}
        </div>
      )}
      {!prompt && !countdown && showsCard && (
        <div ref={area} {...tapGuard}>
          <AddExamCard question={pauseQuestion} onAdd={addExam} onOpenList={exams.length > 0 ? openList : undefined} />
        </div>
      )}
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
