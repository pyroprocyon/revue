import { useContext, useEffect, useRef, useState, type FunctionComponent, type MouseEvent } from 'react';
import { randomUuid } from '../../../shared/randomUuid';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { toast } from '../../../shared/ui/toast';
import {
  canAddExam,
  newExamDraft,
  showsExams,
  nextExams,
  type ExamDraft,
  type ExamOverview,
} from '../application/exams';
import { AddExamCard, ExamCountdown } from './ExamCountdown';
import type { ExamDialogsProps, ExamView } from './ExamDialogs';

const loadExamDialogs = () => import('./ExamDialogs').then(({ ExamDialogs }) => ExamDialogs);

/** Stays mounted without a card to show, because the last deck can disappear while the form is open. */
export function TodayExams({ username, overview }: Readonly<{ username: string; overview: ExamOverview }>) {
  const { exams, choices, nearest } = overview;
  const [Dialogs, setDialogs] = useState<FunctionComponent<ExamDialogsProps>>();
  const [view, setView] = useState<ExamView | null>(null);
  const [unsavedExam, setUnsavedExam] = useState<ExamDraft>();
  const area = useRef<HTMLElement>(null);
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
    const target = opener.current.isConnected ? opener.current : area.current?.querySelector('button');
    opener.current = null;
    requestFocus(target ?? document.querySelector<HTMLElement>('main h1'));
  }, [closed, requestFocus]);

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

  const [nearestExam, ...sameDay] = nextExams(exams);
  return (
    <>
      {nearestExam && nearest ? (
        <ExamCountdown
          ref={area}
          exam={nearestExam}
          sameDay={sameDay}
          today={overview.today}
          facts={nearest}
          onOpen={openOnClick({ kind: 'list' })}
        />
      ) : (
        showsCard && (
          <AddExamCard
            ref={area}
            onAdd={canAddExam(overview) ? openOnClick({ kind: 'new', fromList: false }) : undefined}
            onOpenList={exams.length > 0 ? openOnClick({ kind: 'list' }) : undefined}
          />
        )
      )}
      {view && Dialogs && (
        <Dialogs
          username={username}
          overview={overview}
          view={view}
          onViewChange={show}
          newExam={unsavedExam ?? newExamDraft(randomUuid(), choices)}
          onNewExamChange={setUnsavedExam}
        />
      )}
    </>
  );
}
