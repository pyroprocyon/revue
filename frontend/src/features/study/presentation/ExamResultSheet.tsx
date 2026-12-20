import { ChevronRight, Gauge, Pencil, Trash2, type LucideIcon } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type Ref } from 'react';
import { confirmationChoiceButton, destructiveChoiceButton } from '../../../shared/ui/buttonStyles';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { ConfirmationDialogContent } from '../../../shared/ui/ConfirmationDialogContent';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useRepeatedTapGuard } from '../../../shared/ui/useRepeatedTapGuard';
import { holdsAnswer, type Exam } from '../application/exams';
import { ExamFeelQuestion } from './ExamFeelQuestion';
import { examDayAndTypeText, examNoun, examResultText, examScoreText } from './examPresentation';
import { useRemoveExamResult, useSaveExamResult, writeUnconfirmed } from './ExamProvider';

export type ResultSheetButton = 'score' | 'edit';

type ExamResultSheetProps = Readonly<{
  username: string;
  exam: Exam;
  today: string;
  returnFocusTo?: ResultSheetButton;
  onScore: () => void;
  onEdit: () => void;
  onRemoved: () => void;
  onChangedElsewhere: () => void;
  onClose: () => void;
}>;

export function ExamResultSheet({
  username,
  exam,
  today,
  returnFocusTo,
  onScore,
  onEdit,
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
  const remove = useRef<HTMLButtonElement>(null);
  const answer = useSaveExamResult(username, { onChangedElsewhere });
  const tapGuard = useRepeatedTapGuard(exam.result?.feel ?? '');
  const removal = useRemoveExamResult(username, { onDone: onRemoved, onChangedElsewhere });

  useLayoutEffect(() => {
    if (!removing && focusNext) ({ score, edit, remove })[focusNext].current?.focus();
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
        closing={!answer.isPending}
        onClose={onClose}
      />
      <div {...tapGuard}>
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
            waiting={answer.isPending}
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
            waiting={answer.isPending}
            icon={Pencil}
            label={`Edit ${examNoun(exam.type)}`}
            opensSheet
            onClick={onEdit}
          />
        </div>
        {exam.result && (
          <div className="action-group">
            <SheetRow
              ref={remove}
              waiting={answer.isPending}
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
}: Readonly<{ id: string; title: string; detail: string; closing?: boolean; onClose: () => void }>) {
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

function SheetRow({
  ref,
  icon: Icon,
  label,
  hint,
  value,
  waiting,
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
  waiting: boolean;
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
          <span>{label}</span>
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
