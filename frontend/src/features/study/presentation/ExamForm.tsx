import { CalendarDays, Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type SubmitEvent } from 'react';
import { bulkSelectionGroup, bulkSelectionRow, bulkSelectionRows } from '../../../shared/ui/bulkSelectionStyles';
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
import { SelectionCheckbox } from '../../../shared/ui/SelectionCheckbox';
import { invalidFieldStyle, TextField } from '../../../shared/ui/TextField';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import {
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
import { examDayWithYearText, examNoun, examTypeLabels, savedExamDayText } from './examPresentation';
import { useRemoveExam, useSaveExam } from './ExamProvider';

const EXAM_TYPES: readonly ExamType[] = ['QUIZ', 'EXAM'];

type ExamFormProps = Readonly<{
  username: string;
  overview: ExamOverview;
  saved?: Exam;
  draft: ExamDraft;
  onDraftChange: (fields: Partial<ExamDraft>) => void;
  onClose: () => void;
  onSaved: () => void;
  onRemoved?: () => void;
}>;

export function ExamForm({
  username,
  overview,
  saved,
  draft,
  onDraftChange,
  onClose,
  onSaved,
  onRemoved,
}: ExamFormProps) {
  const headingId = useId();
  const [confirming, setConfirming] = useState(false);
  const removeButton = useRef<HTMLButtonElement>(null);
  const returning = useRef(false);
  const save = useSaveExam(username, onSaved);
  const remove = useRemoveExam(username, () => onRemoved?.());
  const writing = save.isPending || remove.isPending;
  const covers = draft.covers.filter((id) => overview.choices.some((choice) => choice.id === id));
  const exam = { ...draft, covers };
  const dateAllowed = canUseExamDate(draft.date, overview, saved?.date);
  const complete = draft.name.trim() !== '' && dateAllowed && draft.type !== null && covers.length > 0;
  const changed = !(saved && isSameExam(exam, saved));
  const canSave = complete && changed && !writing;

  function change(fields: Partial<ExamDraft>) {
    if (!writing) onDraftChange(fields);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (canSave) save.mutate(exam);
  }

  function keepExam() {
    remove.reset();
    returning.current = true;
    setConfirming(false);
  }

  useLayoutEffect(() => {
    if (confirming || !returning.current) return;
    returning.current = false;
    removeButton.current?.focus();
  }, [confirming]);

  if (saved && confirming) {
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
    <DeckActionModal headingId={headingId} view="exam" onBack={onClose} onCloseGesture={onClose} saving={writing}>
      <ExamSheetHeading
        id={headingId}
        title={saved ? `Edit ${examNoun(saved.type)}` : 'New quiz or exam'}
        closing={!writing}
        onClose={onClose}
      />
      <form className="grid min-w-0 gap-4 sm:gap-5" aria-busy={writing} onSubmit={submit}>
        <TextField
          label="Name"
          placeholder="Biology midterm"
          value={draft.name}
          onChange={(name) => change({ name })}
          maxLength={EXAM_NAME_MAX_LENGTH}
          readOnly={writing}
        />
        <ExamDateField
          date={draft.date}
          earliest={overview.today}
          latest={overview.latestDate}
          problem={draft.date !== '' && !dateAllowed}
          readOnly={writing}
          onChange={(date) => change({ date })}
        />
        <ExamTypeField type={draft.type} onChange={(type) => change({ type })} />
        <CoveredDecksField
          choices={overview.choices}
          covers={covers}
          lostAll={saved?.covers.length === 0}
          onChange={(next) => change({ covers: next })}
        />
        {save.error && changed && <ProblemMessage>{saveProblem(save.error, overview)}</ProblemMessage>}
        {!saved && (
          <div className="grid sm:flex sm:justify-end">
            <FocusKeepingButton type="submit" className={indigoGlassButton} unavailable={!canSave}>
              {save.isPending ? 'Saving…' : 'Save'}
            </FocusKeepingButton>
          </div>
        )}
        {saved && (
          <div className="flex flex-wrap gap-2">
            <FocusKeepingButton
              ref={removeButton}
              className={`${destructiveGlassOutlineButton} ${pairedButton}`}
              unavailable={writing}
              onClick={() => {
                save.reset();
                setConfirming(true);
              }}
            >
              Remove
            </FocusKeepingButton>
            <FocusKeepingButton type="submit" className={`${indigoGlassButton} ${pairedButton}`} unavailable={!canSave}>
              {save.isPending ? 'Saving…' : 'Save changes'}
            </FocusKeepingButton>
          </div>
        )}
      </form>
    </DeckActionModal>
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

function choiceHint({ savedReviewer, paused }: ExamChoice) {
  return [savedReviewer && 'Saved reviewer', paused && 'Paused'].filter(Boolean).join(' · ');
}

/** `lostAll` marks a saved exam whose decks were all deleted or removed from the Library, which Save can't explain. */
function CoveredDecksField({
  choices,
  covers,
  lostAll,
  onChange,
}: Readonly<{
  choices: readonly ExamChoice[];
  covers: readonly string[];
  lostAll: boolean;
  onChange: (covers: readonly string[]) => void;
}>) {
  const ruleId = useId();
  const lostId = useId();
  const showsLost = choices.length > 0 && lostAll && covers.length === 0;
  return (
    <fieldset className="min-w-0" aria-describedby={showsLost ? `${ruleId} ${lostId}` : ruleId}>
      <legend className="mb-1 flex w-full flex-wrap items-baseline justify-between gap-x-3 sm:mb-2">
        <span className="text-label font-semibold">Decks it covers</span>
        <span id={ruleId} className="text-label text-muted">
          Choose at least one
        </span>
      </legend>
      {choices.length === 0 && <FieldHint>Create a deck or save a reviewer first.</FieldHint>}
      {showsLost && (
        <FieldHint id={lostId} className="mb-2">
          Its decks aren’t in your Library anymore.
        </FieldHint>
      )}
      <div className={`${bulkSelectionGroup} ${bulkSelectionRows} empty:hidden`}>
        {choices.map((choice) => {
          const hint = choiceHint(choice);
          return (
            <label key={choice.id} className={`${bulkSelectionRow} py-2 ${hint ? 'list-row-two-line' : ''}`}>
              <span className="min-w-0 flex-1">
                <span className="block wrap-anywhere">{choice.title}</span>
                {hint && <span className="block text-label font-normal text-muted">{hint}</span>}
              </span>
              <SelectionCheckbox
                checked={covers.includes(choice.id)}
                onChange={(checked) =>
                  onChange(checked ? [...covers, choice.id] : covers.filter((id) => id !== choice.id))
                }
              />
            </label>
          );
        })}
      </div>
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
      description={`This removes the ${noun} and its countdown. Your cards and their schedule won’t change.`}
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
          <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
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
