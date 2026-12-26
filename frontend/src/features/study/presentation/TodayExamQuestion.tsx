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
import { ExamReply, ExamScoreOut, HowExamWent, TookExam } from './ExamResultPrompt';
import { usePauseDecks } from './usePauseDecks';

/** Each request is a new object, so the card takes focus again. A removed button leaves focus lost on the page. */
export type CardFocus = Readonly<{ onlyIfLost: boolean }>;

export function useTodayExamResult(username: string, overview: ExamOverview, onFocusCard: (focus: CardFocus) => void) {
  const [tookId, setTookId] = useState<string>();
  const [answeredId, setAnsweredId] = useState<string>();
  const [changingId, setChangingId] = useState<string>();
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
    changing: (exam: Exam) => exam.id === changingId,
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
      setChangingId(undefined);
      answer.mutate({ id: exam.id, draft: { feel } });
    },
    changeAnswer(exam: Exam) {
      setChangingId(exam.id);
      focusCard();
    },
    keepAnswer() {
      answer.reset();
      setChangingId(undefined);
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
  result,
  openView,
}: Readonly<{
  prompt: TodayExamPrompt;
  today: string;
  result: ReturnType<typeof useTodayExamResult>;
  openView: (view: ExamView) => Open;
}>) {
  const { exam } = prompt;
  const addScore = openView({ kind: 'score', saved: exam, back: null });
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
        onHide={askLater}
        onNotYet={openView({ kind: 'edit', saved: exam, back: null, title: 'Change the date' })}
        onYes={() => result.sayYes(exam)}
      />
    );
  }
  const answerFailed = result.answerFailed(exam);
  if (exam.result && !result.saving && !answerFailed && !result.changing(exam)) {
    return (
      <ExamReply
        key={`reply ${exam.id}`}
        result={exam.result}
        next={prompt.kind === 'answered' ? prompt.next : null}
        onChangeAnswer={() => result.changeAnswer(exam)}
        onAddScore={addScore}
        onShowNext={() => result.showNext()}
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
      saveFailed={answerFailed}
      hideFailed={putOffFailed}
      onPick={(feel) => result.answer(exam, feel)}
      onKeep={() => result.keepAnswer()}
      onHide={askLater}
    />
  );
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
    decks: offered,
    failed: failed && (pause.variables?.paused.length ? 'pause' : 'keep'),
    keepAll: () => answer([]),
    pauseAll: () => answer(offered),
  } as const;
}
