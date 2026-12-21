import { useState, type MouseEvent } from 'react';
import { toast } from '../../../shared/ui/toast';
import {
  asksAgain,
  decksToPause,
  examToPauseFor,
  holdsAnswer,
  todayExamPrompt,
  type Exam,
  type ExamFeel,
  type ExamOverview,
  type TodayExamPrompt,
} from '../application/exams';
import type { ExamView } from './ExamDialogs';
import { useAskExamLater, useSaveExamResult, writeUnconfirmed } from './ExamProvider';
import { ExamSavedToday, ExamScoreOut, HowExamWent, TookExam } from './ExamResultPrompt';
import { usePauseDecks } from './usePauseDecks';

/** Each request is a new object, so the card takes focus again. A removed button leaves focus lost on the page. */
export type CardFocus = Readonly<{ onlyIfLost: boolean }>;

export function useTodayExamResult(username: string, overview: ExamOverview, onFocusCard: (focus: CardFocus) => void) {
  const [tookId, setTookId] = useState<string>();
  const [answeredId, setAnsweredId] = useState<string>();
  const focusCard = () => onFocusCard({ onlyIfLost: false });
  const focusCardIfLost = () => onFocusCard({ onlyIfLost: true });
  const answer = useSaveExamResult(username, { onChangedElsewhere: focusCardIfLost });
  const later = useAskExamLater(
    username,
    (latest, id) => {
      const exam = latest.exams.find((saved) => saved.id === id);
      if (exam) toast.show({ tone: 'success', title: putOffText(exam, latest.today) });
      focusCard();
    },
    focusCardIfLost,
  );
  const busy = answer.isPending || later.isPending;

  return {
    prompt: todayExamPrompt(overview, answeredId ? { id: answeredId, saving: answer.isPending } : undefined),
    said: (exam: Exam) => exam.id === tookId,
    saving: answer.isPending ? answer.variables.draft : undefined,
    answerFailed: ({ id, result }: Exam) =>
      writeUnconfirmed(answer.error) && answer.variables?.id === id && !holdsAnswer(result, answer.variables.draft),
    putOffFailed: (exam: Exam) => writeUnconfirmed(later.error) && later.variables === exam.id,
    sayYes(exam: Exam) {
      if (busy) return;
      later.reset();
      setTookId(exam.id);
      focusCard();
    },
    /** Remembered at the tap, because the saved answer is drawn before the save reports success. */
    answer(exam: Exam, feel: ExamFeel) {
      if (busy) return;
      later.reset();
      setAnsweredId(exam.id);
      answer.mutate({ id: exam.id, draft: { feel } });
    },
    askLater(exam: Exam) {
      if (!busy) later.mutate(exam.id);
    },
    showNext() {
      if (busy) return;
      setAnsweredId(undefined);
      focusCard();
    },
  };
}

function putOffText(exam: Exam, today: string) {
  if (!exam.result) return 'Question hidden.';
  return asksAgain(exam, today) ? 'We’ll ask again in two days.' : 'You can add it from Quizzes and exams.';
}

type Open = (event: MouseEvent<HTMLButtonElement>) => void;

export function TodayExamQuestion({
  prompt,
  today,
  examAhead,
  result,
  openView,
  onAddExam,
}: Readonly<{
  prompt: TodayExamPrompt;
  today: string;
  examAhead: boolean;
  result: ReturnType<typeof useTodayExamResult>;
  openView: (view: ExamView) => Open;
  onAddExam?: Open;
}>) {
  const { exam } = prompt;
  const addScore = openView({ kind: 'score', saved: exam, back: null });
  const openList = openView({ kind: 'list' });
  if (prompt.kind === 'savedToday') {
    return (
      <ExamSavedToday exam={exam} today={today} onOpenList={openList} onAddScore={addScore} onAddExam={onAddExam} />
    );
  }
  const askLater = () => result.askLater(exam);
  const putOffFailed = result.putOffFailed(exam);
  if (prompt.kind === 'scoreOut') {
    return (
      <ExamScoreOut
        key={exam.id}
        exam={exam}
        today={today}
        notYetFailed={putOffFailed}
        onNotYet={askLater}
        onYes={addScore}
      />
    );
  }
  if (prompt.kind === 'took' && !result.said(exam)) {
    return (
      <TookExam
        key={exam.id}
        exam={exam}
        today={today}
        testsToAnswer={prompt.testsToAnswer}
        hideFailed={putOffFailed}
        onOpenList={examAhead ? undefined : openList}
        onHide={askLater}
        onNotYet={openView({ kind: 'edit', saved: exam, back: null, title: 'Change the date' })}
        onYes={() => result.sayYes(exam)}
      />
    );
  }
  return (
    <HowExamWent
      key={exam.id}
      exam={exam}
      today={today}
      testsToAnswer={prompt.testsToAnswer}
      saving={result.saving}
      saveFailed={result.answerFailed(exam)}
      hideFailed={putOffFailed}
      onPick={(feel) => result.answer(exam, feel)}
      onHide={askLater}
      onAddScore={addScore}
      lastAction={lastAction()}
    />
  );

  function lastAction() {
    if (prompt.kind === 'answered' && prompt.next) {
      return { label: `Next: ${prompt.next.name}`, onClick: () => result.showNext() };
    }
    return !examAhead && onAddExam ? { label: 'Add your next exam', onClick: onAddExam } : undefined;
  }
}

/** The question about which decks of a past exam to pause, or null when there is nothing to ask. */
export function usePauseQuestion(
  username: string,
  overview: ExamOverview,
  prompt: TodayExamPrompt | null,
  onFocusCard: (focus: CardFocus) => void,
) {
  const pause = usePauseDecks(username, {
    onDone: () => onFocusCard({ onlyIfLost: false }),
    onChangedElsewhere: () => onFocusCard({ onlyIfLost: true }),
  });
  const exam = examToPauseFor(overview, prompt);
  if (!exam) return null;
  const { offered } = decksToPause(overview, exam);
  const failed = writeUnconfirmed(pause.error) && pause.variables?.id === exam.id;
  const answer = (paused: typeof offered) => {
    if (!pause.isPending) pause.mutate({ id: exam.id, offered, paused });
  };
  return {
    exam,
    isUnderItsAnswer: prompt?.kind === 'answered' && prompt.exam === exam,
    decks: offered,
    failed: failed && (pause.variables?.paused.length ? 'pause' : 'keep'),
    keepAll: () => answer([]),
    pauseAll: () => answer(offered),
  } as const;
}
