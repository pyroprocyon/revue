import { CalendarDays, Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type Ref, type SubmitEvent } from 'react';
import {
  confirmationChoiceButton,
  destructiveChoiceButton,
  destructiveGlassOutlineButton,
  indigoGlassButton,
  pairedButton,
} from '../../../shared/ui/buttonStyles';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { ConfirmationDialogContent } from '../../../shared/ui/ConfirmationDialogContent';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FieldHint } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { FieldWarning, ProblemMessage } from '../../../shared/ui/InlineWarning';
import { segmentedControl, segmentedRadioOption } from '../../../shared/ui/SegmentedChoice';
import { invalidFieldStyle, TextField } from '../../../shared/ui/TextField';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import {
  choicesByTitle,
  canUseExamDate,
  EXAM_NAME_MAX_LENGTH,
  ExamFailure,
  isSameExam,
  type Exam,
  type ExamChoice,
  type ExamDraft,
  type ExamOverview,
  type ExamType,
} from '../application/exams';
import { ChooseDecks, CoveredDecksField } from './ExamDecks';
import { examDayWithYearText, examNoun, examTypeLabels, savedExamDayText } from './examPresentation';
import { useRemoveExam, useSaveExam } from './ExamProvider';

const EXAM_TYPES: readonly ExamType[] = ['QUIZ', 'EXAM'];

type ExamFormProps = Readonly<{
  username: string;
  overview: ExamOverview;
  saved?: Exam;
  movesDate?: boolean;
  draft: ExamDraft;
  onDraftChange: (fields: Partial<ExamDraft>) => void;
  onClose: () => void;
  onSaved: () => void;
  onRemoved?: () => void;
  onChangedElsewhere?: () => void;
}>;

export function ExamForm({
  username,
  overview,
  saved,
  movesDate = false,
  draft,
  onDraftChange,
  onClose,
  onSaved,
  onRemoved,
  onChangedElsewhere,
}: ExamFormProps) {
  const headingId = useId();
  const [step, setStep] = useState<'form' | 'decks' | 'remove'>('form');
  const previousStep = useRef(step);
  const chooseButton = useRef<HTMLButtonElement>(null);
  const removeButton = useRef<HTMLButtonElement>(null);
  const save = useSaveExam(username, onSaved, onChangedElsewhere);
  const remove = useRemoveExam(username, () => onRemoved?.());
  const writing = save.isPending || remove.isPending;
  const locked = lockedFields(saved, movesDate);
  const exam = examToSave(draft, saved, locked, overview.choices);
  const { covers } = exam;
  const dateAllowed = canUseExamDate(exam.date, overview, saved?.date);
  const complete =
    draft.name.trim() !== '' && dateAllowed && draft.type !== null && (locked.decks || covers.length > 0);
  const changed = !(saved && isSameExam(exam, saved));
  const canSave = complete && changed && !writing;

  function change(fields: Partial<ExamDraft>) {
    if (!writing) onDraftChange(fields);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) save.mutate(exam);
  }

  function askToRemove() {
    save.reset();
    setStep('remove');
  }

  function keepExam() {
    remove.reset();
    setStep('form');
  }

  useLayoutEffect(() => {
    const left = previousStep.current;
    previousStep.current = step;
    const openers = { decks: chooseButton, remove: removeButton };
    if (step === 'form' && left !== 'form') openers[left].current?.focus();
  }, [step]);

  const choices = choicesByTitle(overview.choices);
  const canChooseDecks = choices.length > 0 && !locked.decks;
  if (!canChooseDecks && step === 'decks') setStep('form');
  if (canChooseDecks && step === 'decks') {
    const backToForm = () => setStep('form');
    return (
      <DeckActionModal headingId={headingId} view="decks" onBack={backToForm} onCloseGesture={backToForm}>
        <ChooseDecks
          titleId={headingId}
          choices={choices}
          covers={covers}
          onChange={(next) => change({ covers: next })}
          onDone={backToForm}
        />
      </DeckActionModal>
    );
  }

  if (saved && step === 'remove') {
    return (
      <DeckActionModal
        headingId={headingId}
        view="confirm"
        onBack={keepExam}
        onCloseGesture={keepExam}
        saving={writing}
      >
        <RemoveExam
          titleId={headingId}
          exam={saved}
          today={overview.today}
          removing={remove.isPending}
          failed={remove.isError}
          onKeep={keepExam}
          onRemove={() => remove.mutate(saved.id)}
        />
      </DeckActionModal>
    );
  }

  return (
    <DeckActionModal
      headingId={headingId}
      view="exam"
      onBack={onClose}
      onCloseGesture={saved && changed ? undefined : onClose}
      saving={writing}
    >
      <ExamSheetHeading id={headingId} title={formTitle(saved, movesDate)} closing={!writing} onClose={onClose} />
      <form className="dialog-column" aria-busy={writing} onSubmit={submit}>
        <div className="dialog-scroll grid gap-4 sm:gap-5">
          <TextField
            label="Name"
            placeholder="Biology midterm"
            value={draft.name}
            onChange={(name) => change({ name })}
            maxLength={EXAM_NAME_MAX_LENGTH}
            readOnly={writing}
          />
          {!locked.date && (
            <ExamDateField
              date={draft.date}
              earliest={overview.today}
              latest={overview.latestDate}
              problem={draft.date !== '' && !dateAllowed}
              readOnly={writing}
              onChange={(date) => change({ date })}
            />
          )}
          <ExamTypeField type={draft.type} onChange={(type) => change({ type })} />
          {!locked.decks && (
            <CoveredDecksField
              choices={choices}
              covers={covers}
              lostAll={saved?.covers.length === 0}
              chooseButton={chooseButton}
              onChoose={writing ? undefined : () => setStep('decks')}
            />
          )}
          {saved && locked.date && (
            <FieldHint>The date and decks stay as they were on {examNoun(saved.type)} day.</FieldHint>
          )}
        </div>
        <div className="pinned-sheet-actions grid min-w-0 gap-4 sm:mt-1 sm:gap-5">
          {save.error && changed && <ProblemMessage>{saveProblem(save.error, overview)}</ProblemMessage>}
          <ExamFormButtons
            editing={saved !== undefined}
            saving={save.isPending}
            canSave={canSave}
            removeButton={removeButton}
            onRemove={writing ? undefined : askToRemove}
          />
        </div>
      </form>
    </DeckActionModal>
  );
}

type LockedFields = Readonly<{ date: boolean; decks: boolean }>;

function lockedFields(saved: Exam | undefined, movesDate: boolean): LockedFields {
  const isPast = saved !== undefined && saved.daysLeft < 0;
  return { date: isPast && !movesDate, decks: isPast };
}

function examToSave(
  draft: ExamDraft,
  saved: Exam | undefined,
  locked: LockedFields,
  choices: readonly ExamChoice[],
): ExamDraft {
  return {
    ...draft,
    date: saved && locked.date ? saved.date : draft.date,
    covers:
      saved && locked.decks ? saved.covers : draft.covers.filter((id) => choices.some((choice) => choice.id === id)),
  };
}

function formTitle(saved: Exam | undefined, movesDate: boolean) {
  if (!saved) return 'New quiz or exam';
  return movesDate ? 'Change the date' : `Edit ${examNoun(saved.type)}`;
}

function ExamFormButtons({
  editing,
  saving,
  canSave,
  removeButton,
  onRemove,
}: Readonly<{
  editing: boolean;
  saving: boolean;
  canSave: boolean;
  removeButton: Ref<HTMLButtonElement>;
  onRemove?: () => void;
}>) {
  if (!editing) {
    return (
      <div className="grid sm:flex sm:justify-end">
        <FocusKeepingButton type="submit" className={indigoGlassButton} unavailable={!canSave}>
          {saving ? 'Saving…' : 'Save'}
        </FocusKeepingButton>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap gap-2">
      <FocusKeepingButton
        ref={removeButton}
        className={`${destructiveGlassOutlineButton} ${pairedButton}`}
        unavailable={onRemove === undefined}
        onClick={onRemove}
      >
        Remove
      </FocusKeepingButton>
      <FocusKeepingButton type="submit" className={`${indigoGlassButton} ${pairedButton}`} unavailable={!canSave}>
        {saving ? 'Saving…' : 'Save changes'}
      </FocusKeepingButton>
    </div>
  );
}

function saveProblem(error: Error, { latestDate }: ExamOverview) {
  const reason = error instanceof ExamFailure ? error.reason : 'unknown';
  if (reason === 'INVALID_DATE') return `Choose a date from today to ${examDayWithYearText(latestDate)}.`;
  if (reason === 'DECK_UNAVAILABLE')
    return 'A deck you chose is no longer in your Library. Check the decks, then save again.';
  if (reason === 'EXAM_LIMIT')
    return 'You’ve reached the limit of saved quizzes and exams. Remove one from the list, then save this one.';
  return 'We couldn’t confirm the save. Check your connection and try again. What you entered is still here.';
}

export function ExamSheetHeading({
  id,
  title,
  closing = true,
  onClose,
}: Readonly<{ id: string; title: string; closing?: boolean; onClose: () => void }>) {
  return (
    <header className="mb-2 flex items-center justify-between gap-3 sm:mb-4">
      <h2 id={id} className="min-w-0 text-section font-bold tracking-tight wrap-anywhere">
        {title}
      </h2>
      <CloseButton
        label="Close"
        data-deck-dialog-focus=""
        aria-disabled={!closing}
        onClick={closing ? onClose : undefined}
      />
    </header>
  );
}

function ExamDateField({
  date,
  earliest,
  latest,
  problem,
  readOnly,
  onChange,
}: Readonly<{
  date: string;
  earliest: string;
  latest: string;
  problem: boolean;
  readOnly: boolean;
  onChange: (date: string) => void;
}>) {
  const fieldId = useId();
  const hintId = useId();
  const problemId = useId();
  const [focused, setFocused] = useState(false);
  // Chromium reports the year 2026 as 2, 20 and 202 while it is typed.
  const showsProblem = problem && !(focused && date < '1000');
  return (
    <div>
      <label htmlFor={fieldId} className="text-label font-semibold">
        Date
      </label>
      <div className="exam-date-field mt-1 sm:mt-2">
        <input
          id={fieldId}
          type="date"
          required
          value={date}
          min={date !== '' && date < earliest && !problem ? date : earliest}
          max={latest}
          readOnly={readOnly}
          aria-invalid={showsProblem || undefined}
          aria-describedby={showsProblem ? `${problemId} ${hintId}` : hintId}
          className={`text-entry-field py-2 sm:py-3 ${showsProblem ? invalidFieldStyle : ''}`}
          onChange={(event) => onChange(event.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onClick={(event) => openDatePicker(event.currentTarget)}
        />
        <span aria-hidden="true" className={`exam-date-text ${date ? '' : 'text-muted'}`}>
          {date ? examDayWithYearText(date) : 'Choose a date'}
        </span>
        <CalendarDays aria-hidden="true" className="exam-date-icon size-5 text-muted" />
      </div>
      {showsProblem && (
        <FieldWarning id={problemId}>Choose a date from today to {examDayWithYearText(latest)}.</FieldWarning>
      )}
      <FieldHint id={hintId} className="mt-2">
        Counts down on Today. It doesn’t change when cards come due.
      </FieldHint>
    </div>
  );
}

/** Desktop browsers open the calendar only from their own small icon, which this field replaces. */
function openDatePicker(input: HTMLInputElement) {
  if (input.readOnly) return;
  try {
    input.showPicker?.();
  } catch {
    // A browser may refuse the picker. The date can still be typed.
  }
}

function ExamTypeField({ type, onChange }: Readonly<{ type: ExamType | null; onChange: (type: ExamType) => void }>) {
  const group = useId();
  const hintId = useId();
  const options = useRef<HTMLDivElement>(null);
  useActionFrame(options);
  return (
    <fieldset className="min-w-0" aria-describedby={hintId}>
      <legend className="mb-1 text-label font-semibold sm:mb-2">Type</legend>
      <div
        ref={options}
        className={`${segmentedControl} grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,5.25rem),1fr))]`}
      >
        {EXAM_TYPES.map((option) => (
          <label key={option} className={segmentedRadioOption}>
            <input
              type="radio"
              name={group}
              required
              className="sr-only"
              checked={option === type}
              onChange={() => onChange(option)}
            />
            <span className="min-w-0">{examTypeLabels[option]}</span>
          </label>
        ))}
      </div>
      <FieldHint id={hintId} className="mt-2">
        Long tests, midterms and finals count as exams.
      </FieldHint>
    </fieldset>
  );
}

function RemoveExam({
  titleId,
  exam,
  today,
  removing,
  failed,
  onKeep,
  onRemove,
}: Readonly<{
  titleId: string;
  exam: Exam;
  today: string;
  removing: boolean;
  failed: boolean;
  onKeep: () => void;
  onRemove: () => void;
}>) {
  const descriptionId = useId();
  const noun = examNoun(exam.type);
  return (
    <ConfirmationDialogContent
      title={`Remove ${noun}?`}
      titleId={titleId}
      description={`This removes the ${noun}${exam.result ? ', its countdown and its result' : ' and its countdown'}. Your cards and their schedule won’t change.`}
      descriptionId={descriptionId}
      items={
        <li>
          <span className="block font-semibold">{exam.name}</span>
          <span className="block text-muted">{savedExamDayText(exam.date, today)}</span>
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
