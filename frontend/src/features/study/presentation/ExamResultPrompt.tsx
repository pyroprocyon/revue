import { Check, Flag, Gauge, Pause, Plus, type LucideIcon } from 'lucide-react';
import { useId, type MouseEvent, type ReactNode } from 'react';
import {
  accentSecondaryButton,
  neutralGlassOutlineButton,
  pairedButton,
  quietGlassOutline,
  secondaryButton,
  textLink,
} from '../../../shared/ui/buttonStyles';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import type { Exam, ExamChoice, ExamFeel, ExamResultDraft } from '../application/exams';
import { ExamCardRow } from './ExamCountdown';
import { ExamFeelQuestion, scoreInvitation } from './ExamFeelQuestion';
import { examFeelLabels, examScoreText, savedExamDayText } from './examPresentation';
import { dueTodayText, type DueCards } from './pausePresentation';

type Open = (event: MouseEvent<HTMLButtonElement>) => void;

const contentInset = 'mx-1 sm:mx-2 @min-[34rem]:ms-14';
const yesButton = `${neutralGlassOutlineButton} ${pairedButton} [--glass-edge-color:var(--color-success)] [--glass-outline-soft:var(--color-success-soft)]`;

function Question({
  icon: Icon = Flag,
  title,
  detail,
  onHide,
  children,
}: Readonly<{
  icon?: LucideIcon;
  title: ReactNode;
  detail: string;
  onHide?: () => void;
  children: ReactNode;
}>) {
  const headingId = useId();
  return (
    <section aria-labelledby={headingId}>
      <div className="flex items-start gap-[min(0.75rem,12px)] px-[min(0.25rem,4px)] py-1 sm:px-2">
        <span className="collection-icon mt-0.5 bg-accent-soft text-accent @max-[14rem]:hidden!">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 id={headingId} tabIndex={-1} className="text-body font-semibold text-balance wrap-anywhere outline-none">
            {title}
          </h2>
          <p className="text-label text-pretty wrap-anywhere text-muted">{detail}</p>
        </div>
        {onHide && <CloseButton label="Hide this question" className={quietGlassOutline} onClick={onHide} />}
      </div>
      {children}
    </section>
  );
}

function dayText(exam: Exam, today: string, count?: string | false) {
  return [savedExamDayText(exam.date, today), count].filter(Boolean).join(' · ');
}

function NotYetOrYes({ onNotYet, onYes }: Readonly<{ onNotYet: Open; onYes: Open }>) {
  return (
    <div className={`mt-2 mb-1 flex flex-wrap gap-2 ${contentInset}`}>
      <button type="button" className={`${neutralGlassOutlineButton} ${pairedButton}`} onClick={onNotYet}>
        Not yet
      </button>
      <button type="button" className={yesButton} onClick={onYes}>
        <Check aria-hidden="true" className="size-5 shrink-0 text-success" />
        Yes
      </button>
    </div>
  );
}

const HIDE_FAILED = 'We couldn’t hide this question. Check your connection and try again.';

function Failure({ children }: Readonly<{ children: string }>) {
  return <ProblemMessage className={`mt-2 mb-1 px-1 ${contentInset}`}>{children}</ProblemMessage>;
}

export function TookExam({
  exam,
  today,
  testsToAnswer,
  hideFailed,
  onOpenList,
  onHide,
  onNotYet,
  onYes,
}: Readonly<{
  exam: Exam;
  today: string;
  testsToAnswer: number;
  hideFailed: boolean;
  onOpenList?: Open;
  onHide: () => void;
  onNotYet: Open;
  onYes: Open;
}>) {
  return (
    <Question
      detail={dayText(exam, today, testsToAnswer > 1 && `${testsToAnswer} tests to answer`)}
      title={
        <>
          Did you take{' '}
          {onOpenList ? (
            <button
              type="button"
              aria-haspopup="dialog"
              className="-my-4 max-w-full rounded-inset py-4 text-start wrap-anywhere focus-visible:focus-ring"
              onClick={onOpenList}
            >
              <span className={textLink}>{exam.name}</span>?
            </button>
          ) : (
            `${exam.name}?`
          )}
        </>
      }
      onHide={onHide}
    >
      <NotYetOrYes onNotYet={onNotYet} onYes={onYes} />
      {hideFailed && <Failure>{HIDE_FAILED}</Failure>}
    </Question>
  );
}

type LastAction = Readonly<{ label: string; onClick: Open }>;

export function HowExamWent({
  exam,
  today,
  testsToAnswer,
  saving,
  saveFailed,
  hideFailed,
  onPick,
  onHide,
  onAddScore,
  lastAction,
}: Readonly<{
  exam: Exam;
  today: string;
  /** Counts this exam until it has an answer. */
  testsToAnswer: number;
  saving?: ExamResultDraft;
  saveFailed: boolean;
  hideFailed: boolean;
  onPick: (feel: ExamFeel) => void;
  onHide: () => void;
  onAddScore: Open;
  lastAction?: LastAction;
}>) {
  const question = `How did ${exam.name} go?`;
  return (
    <Question
      detail={dayText(
        exam,
        today,
        exam.result ? testsLeftText(testsToAnswer) : testsToAnswer > 1 && `${testsToAnswer} tests to answer`,
      )}
      title={question}
      onHide={exam.result ? undefined : onHide}
    >
      <div className={`mt-2 mb-1 grid gap-3 ${contentInset}`}>
        <ExamFeelQuestion
          label={question}
          result={exam.result}
          saving={saving}
          failed={saveFailed}
          answeredHere
          textInset="px-1"
          onPick={onPick}
        />
        {exam.result && (
          <div className={lastAction ? 'flex flex-wrap gap-2' : 'grid sm:flex sm:justify-end'}>
            <button
              type="button"
              aria-haspopup="dialog"
              className={`${secondaryButton} ${lastAction ? pairedButton : ''}`}
              onClick={onAddScore}
            >
              Add your score
            </button>
            {lastAction && (
              <button
                type="button"
                className={`${accentSecondaryButton} ${pairedButton} wrap-anywhere`}
                onClick={lastAction.onClick}
              >
                {lastAction.label}
              </button>
            )}
          </div>
        )}
      </div>
      {hideFailed && <Failure>{HIDE_FAILED}</Failure>}
    </Question>
  );
}

function testsLeftText(tests: number) {
  if (tests === 0) return false;
  return tests === 1 ? '1 test left to answer' : `${tests} tests left to answer`;
}

export function ExamScoreOut({
  exam,
  today,
  notYetFailed,
  onNotYet,
  onYes,
}: Readonly<{ exam: Exam; today: string; notYetFailed: boolean; onNotYet: () => void; onYes: Open }>) {
  return (
    <Question detail={dayText(exam, today)} title={`Is your ${exam.name} score out?`}>
      <p className={`mt-2 mb-3 px-1 text-label text-pretty ${contentInset}`}>{scoreInvitation}</p>
      <NotYetOrYes onNotYet={onNotYet} onYes={onYes} />
      {notYetFailed && <Failure>We couldn’t confirm the save. Check your connection and try again.</Failure>}
    </Question>
  );
}

export function PauseDecks({
  examName,
  decks,
  dueCards,
  failed,
  onKeep,
  onPause,
  onChoose,
}: Readonly<{
  /** Left out right under the exam's own answer. */
  examName?: string;
  decks: readonly ExamChoice[];
  dueCards: DueCards;
  failed: 'keep' | 'pause' | false;
  onKeep: () => void;
  onPause: () => void;
  onChoose: Open;
}>) {
  const button = `${neutralGlassOutlineButton} ${pairedButton}`;
  const one = decks.length === 1;
  const due = dueTodayText(decks, dueCards);
  return (
    <Question
      icon={Pause}
      title={one ? `Pause ${decks[0].title}?` : `Pause decks from ${examName ?? 'this exam'}?`}
      detail={one && examName ? `From ${examName} · ${due}` : due}
    >
      <div className={`mt-2 mb-1 flex flex-wrap gap-2 ${contentInset}`}>
        <button type="button" className={button} onClick={onKeep}>
          {one ? 'Keep it' : 'Keep all'}
        </button>
        {one ? (
          <button type="button" className={button} onClick={onPause}>
            Pause it
          </button>
        ) : (
          <button type="button" aria-haspopup="dialog" className={button} onClick={onChoose}>
            Choose decks
          </button>
        )}
      </div>
      {failed && (
        <Failure>
          {failed === 'pause'
            ? 'Your deck couldn’t be paused. Check your connection and try again.'
            : 'We couldn’t confirm the save. Check your connection and try again.'}
        </Failure>
      )}
    </Question>
  );
}

export const laterRow = 'border-t border-line pt-1';

export function ExamSavedToday({
  exam,
  today,
  onOpenList,
  onAddScore,
  onAddExam,
}: Readonly<{ exam: Exam; today: string; onOpenList: Open; onAddScore: Open; onAddExam?: Open }>) {
  if (!exam.result) return null;
  const score = examScoreText(exam.result);
  return (
    <>
      <ExamCardRow icon={Flag} onClick={onOpenList}>
        <span className="wrap-anywhere">
          {exam.name}: {examFeelLabels[exam.result.feel]}
        </span>
        <span className="text-label font-normal text-muted tabular-nums">
          {score ?? savedExamDayText(exam.date, today)}
        </span>
      </ExamCardRow>
      {score === null && (
        <div className={laterRow}>
          <ExamCardRow icon={Gauge} onClick={onAddScore}>
            Add your score
          </ExamCardRow>
        </div>
      )}
      {onAddExam && (
        <div className={laterRow}>
          <ExamCardRow icon={Plus} onClick={onAddExam}>
            Add your next exam
          </ExamCardRow>
        </div>
      )}
    </>
  );
}
