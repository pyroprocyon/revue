import { ChevronRight, Gauge, Pause, Pencil, Trash2, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { confirmationChoiceButton, destructiveChoiceButton } from '../../../shared/ui/buttonStyles';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { ConfirmationDialogContent } from '../../../shared/ui/ConfirmationDialogContent';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useRepeatedTapGuard } from '../../../shared/ui/useRepeatedTapGuard';
import { examTotals } from '../application/examAces';
import { holdsAnswer, type Exam, type ExamChoice } from '../application/exams';
import { ExamFeelQuestion } from './ExamFeelQuestion';
import { ExamHand } from './ExamHand';
import { examDayAndTypeText, examNoun, examResultText, examScoreText } from './examPresentation';
import { useExamAces, useRemoveExamResult, useSaveExamResult, writeUnconfirmed } from './ExamProvider';
import { dueTodayText, type DueCards } from './pausePresentation';
import { useExamHandSheet } from './useExamHandSheet';
import { usePauseDecks } from './usePauseDecks';

export type ResultSheetButton = 'score' | 'edit' | 'pause';

type ExamResultSheetProps = Readonly<{
  username: string;
  exam: Exam;
  today: string;
  /** The decks this exam can still pause. */
  decks: readonly ExamChoice[];
  dueCards: DueCards;
  returnFocusTo?: ResultSheetButton;
  onScore: () => void;
  onEdit: () => void;
  onChoosePaused: () => void;
  onPaused: () => void;
  onRemoved: () => void;
  onChangedElsewhere: () => void;
  onClose: () => void;
}>;

export function ExamResultSheet({
  username,
  exam,
  today,
  decks,
  dueCards,
  returnFocusTo,
  onScore,
  onEdit,
  onChoosePaused,
  onPaused,
  onRemoved,
  onChangedElsewhere,
  onClose,
}: ExamResultSheetProps) {
  const headingId = useId();
  const [removing, setRemoving] = useState<Exam>();
  const [answeredHere, setAnsweredHere] = useState(false);
  const [focusNext, setFocusNext] = useState<ResultSheetButton | 'remove' | undefined>(returnFocusTo);
  const score = useRef<HTMLButtonElement>(null);
  const edit = useRef<HTMLButtonElement>(null);
  const pause = useRef<HTMLButtonElement>(null);
  const remove = useRef<HTMLButtonElement>(null);
  const answer = useSaveExamResult(username, { onChangedElsewhere });
  const tapGuard = useRepeatedTapGuard(exam.result?.feel ?? '');
  const removal = useRemoveExamResult(username, { onDone: onRemoved, onChangedElsewhere });
  const pausing = usePauseDecks(username, { onDone: onPaused, onChangedElsewhere });
  const writing = answer.isPending || pausing.isPending;
  const { data: aces } = useExamAces(username, exam, onChangedElsewhere);
  const hand = aces && examTotals(aces.decks);
  const hasHand = hand !== undefined && hand.keepers > 0;
  const content = useExamHandSheet(hasHand && !removing);

  useLayoutEffect(() => {
    if (!removing && focusNext) ({ score, edit, pause, remove })[focusNext].current?.focus();
  }, [removing, focusNext]);

  if (removing) {
    const keep = () => {
      removal.reset();
      setFocusNext('remove');
      setRemoving(undefined);
    };
    return (
      <DeckActionModal
        headingId={headingId}
        view="confirm"
        onBack={keep}
        onCloseGesture={keep}
        saving={removal.isPending}
      >
        <RemoveResult
          titleId={headingId}
          exam={removing}
          removing={removal.isPending}
          failed={writeUnconfirmed(removal.error)}
          onKeep={keep}
          onRemove={() => removal.mutate(removing.id)}
        />
      </DeckActionModal>
    );
  }

  const savedScore = exam.result && examScoreText(exam.result);
  const { draft } = answer.variables ?? {};
  const failed = writeUnconfirmed(answer.error) && draft !== undefined && !holdsAnswer(exam.result, draft);
  return (
    <DeckActionModal headingId={headingId} view="exam" onBack={onClose} onCloseGesture={onClose}>
      <ExamSheetTitle
        id={headingId}
        title={exam.name}
        detail={examDayAndTypeText(exam, today)}
        closing={!writing}
        onClose={onClose}
      />
      <div ref={content} aria-busy={pausing.isPending} className="dialog-scroll" {...tapGuard}>
        {hasHand && <ExamHand username={username} exam={exam} hand={hand} />}
        <p className={`text-label font-semibold ${exam.result ? 'mb-2' : 'mb-1'}`}>How did it go?</p>
        <div className="grid gap-3">
          <ExamFeelQuestion
            label={`How did ${exam.name} go?`}
            result={exam.result}
            saving={answer.isPending ? draft : undefined}
            failed={failed}
            answeredHere={answeredHere}
            onPick={(feel) => {
              setAnsweredHere(true);
              answer.mutate({ id: exam.id, draft: { feel } });
            }}
          />
        </div>
        <div className="action-group">
          <SheetRow
            ref={score}
            waiting={writing}
            icon={Gauge}
            label={savedScore ? 'Your score' : 'Add your score'}
            hint={exam.result ? undefined : 'Choose how it went first'}
            value={savedScore}
            unavailable={!exam.result}
            opensSheet
            onClick={onScore}
          />
          <SheetRow
            ref={edit}
            waiting={writing}
            icon={Pencil}
            label={`Edit ${examNoun(exam.type)}`}
            opensSheet
            onClick={onEdit}
          />
          {decks.length > 0 && (
            <SheetRow
              ref={pause}
              waiting={writing}
              icon={Pause}
              label={decks.length === 1 ? `Pause ${decks[0].title}` : 'Pause decks'}
              hint={decks.length === 1 ? dueTodayText(decks, dueCards) : `${decks.length} are still active`}
              opensSheet={decks.length > 1}
              onClick={() => {
                if (decks.length > 1) onChoosePaused();
                else pausing.mutate({ id: exam.id, offered: decks, paused: decks });
              }}
            />
          )}
        </div>
        {writeUnconfirmed(pausing.error) && decks.length === 1 && (
          <ProblemMessage className="mt-3 px-1">
            Your deck couldn’t be paused. Check your connection and try again.
          </ProblemMessage>
        )}
        {exam.result && (
          <div className="action-group">
            <SheetRow
              ref={remove}
              waiting={writing}
              icon={Trash2}
              label="Remove result"
              destructive
              onClick={() => setRemoving(exam)}
            />
          </div>
        )}
      </div>
    </DeckActionModal>
  );
}

export function ExamSheetTitle({
  id,
  title,
  detail,
  closing = true,
  onClose,
}: Readonly<{ id: string; title: string; detail: ReactNode; closing?: boolean; onClose: () => void }>) {
  return (
    <header className="mb-3 flex items-start justify-between gap-3">
      <div className="grid min-w-0 gap-0.5 pt-2">
        <h2 id={id} className="text-section font-bold tracking-tight wrap-anywhere">
          {title}
        </h2>
        <p className="text-label text-muted">{detail}</p>
      </div>
      <CloseButton
        label="Close"
        data-deck-dialog-focus=""
        aria-disabled={!closing}
        onClick={closing ? onClose : undefined}
      />
    </header>
  );
}

export function SheetRow({
  ref,
  icon: Icon,
  label,
  hint,
  value,
  waiting = false,
  unavailable = false,
  destructive = false,
  opensSheet = false,
  onClick,
}: Readonly<{
  ref: Ref<HTMLButtonElement>;
  icon: LucideIcon;
  label: string;
  hint?: string;
  value?: string | null;
  waiting?: boolean;
  unavailable?: boolean;
  destructive?: boolean;
  opensSheet?: boolean;
  onClick: () => void;
}>) {
  return (
    <button
      ref={ref}
      type="button"
      disabled={unavailable}
      aria-disabled={waiting || undefined}
      className={`action-row ${hint ? 'list-row-two-line' : ''} ${destructive ? 'text-destructive' : ''}`}
      onClick={waiting ? undefined : onClick}
    >
      <Icon aria-hidden="true" className="size-[min(1.5rem,24px)] shrink-0" />
      <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
        <span className="grid min-w-0 gap-0.5">
          <span className="wrap-anywhere">{label}</span>
          {hint && <span className="text-label font-normal text-muted">{hint}</span>}
        </span>
        {value && <span className="text-label font-normal text-muted tabular-nums">{value}</span>}
      </span>
      {opensSheet && !unavailable && (
        <ChevronRight aria-hidden="true" className="size-[min(1.25rem,20px)] shrink-0 text-muted" />
      )}
    </button>
  );
}

function RemoveResult({
  titleId,
  exam,
  removing,
  failed,
  onKeep,
  onRemove,
}: Readonly<{
  titleId: string;
  exam: Exam;
  removing: boolean;
  failed: boolean;
  onKeep: () => void;
  onRemove: () => void;
}>) {
  const descriptionId = useId();
  return (
    <ConfirmationDialogContent
      title="Remove result?"
      titleId={titleId}
      description={`This removes how the ${examNoun(exam.type)} went and its score. The ${examNoun(exam.type)} stays in your list.`}
      descriptionId={descriptionId}
      items={
        <li>
          <span className="block font-semibold">{exam.name}</span>
          {exam.result && <span className="block text-muted tabular-nums">{examResultText(exam.result)}</span>}
        </li>
      }
      cancel={{ label: 'Keep', disabled: removing, onClick: onKeep }}
      busy={removing}
      confirmAction={
        <FocusKeepingButton
          aria-describedby={descriptionId}
          className={`${destructiveChoiceButton} ${confirmationChoiceButton}`}
          unavailable={removing}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" className="size-5 shrink-0" />
          {removing ? 'Removing…' : 'Remove'}
        </FocusKeepingButton>
      }
    >
      {failed && (
        <ProblemMessage className="mt-3">
          We couldn’t confirm the removal. Check your connection and try again.
        </ProblemMessage>
      )}
    </ConfirmationDialogContent>
  );
}
