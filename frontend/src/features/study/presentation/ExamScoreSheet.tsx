import { useId, useRef, useState, type Ref, type SubmitEvent } from 'react';
import { indigoGlassButton, pairedButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { FieldWarning, ProblemMessage } from '../../../shared/ui/InlineWarning';
import { segmentedControl, segmentedRadioOption } from '../../../shared/ui/SegmentedChoice';
import { invalidFieldStyle } from '../../../shared/ui/TextField';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { ExamFailure, readScore, type Exam, type ScoreKind, type ScoreProblem } from '../application/exams';
import { savedExamDayText } from './examPresentation';
import { useSaveExamResult, writeUnconfirmed } from './ExamProvider';
import { ExamSheetTitle } from './ExamResultSheet';

const scoreKinds: readonly ScoreKind[] = ['POINTS', 'PERCENT'];
const scoreKindLabels: Record<ScoreKind, string> = { POINTS: 'Points', PERCENT: 'Percent' };

type Typed = Readonly<{ kind: ScoreKind; points: string; total: string; percent: string }>;

function savedAmounts(exam: Exam): Typed {
  const score = exam.result?.score ?? null;
  const text = score === null ? '' : String(score);
  if (exam.result?.scoreKind === 'PERCENT') return { kind: 'PERCENT', points: '', total: '', percent: text };
  return { kind: 'POINTS', points: text, total: String(exam.result?.total ?? ''), percent: '' };
}

export function ExamScoreSheet({
  username,
  exam,
  today,
  onSaved,
  onChangedElsewhere,
  onClose,
}: Readonly<{
  username: string;
  exam: Exam;
  today: string;
  onSaved: () => void;
  onChangedElsewhere: () => void;
  onClose: () => void;
}>) {
  const headingId = useId();
  const problemId = useId();
  const [saved] = useState(() => savedAmounts(exam));
  const [typed, setTyped] = useState(saved);
  const [problem, setProblem] = useState<ScoreProblem>();
  const scoreField = useRef<HTMLInputElement>(null);
  const totalField = useRef<HTMLInputElement>(null);
  const save = useSaveExamResult(username, { onDone: onSaved, onChangedElsewhere });
  const saving = save.isPending;
  const percent = typed.kind === 'PERCENT';
  const amounts = percent ? { score: typed.percent, total: '100' } : { score: typed.points, total: typed.total };
  const filled = amounts.score.trim() !== '' && amounts.total.trim() !== '';
  const changed = (['kind', 'points', 'total', 'percent'] as const).some((field) => typed[field] !== saved[field]);

  function change(fields: Partial<Typed>) {
    if (saving) return;
    setTyped((earlier) => ({ ...earlier, ...fields }));
    setProblem(undefined);
    save.reset();
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!filled || saving) return;
    const score = readScore(typed.kind, amounts);
    if ('field' in score) {
      setProblem(score);
      (score.field === 'score' ? scoreField : totalField).current?.focus();
      return;
    }
    save.mutate({ id: exam.id, draft: score });
  }

  const describe = (field: ScoreProblem['field']) =>
    problem?.field === field ? { 'aria-invalid': true, 'aria-describedby': problemId } : {};
  return (
    <DeckActionModal
      headingId={headingId}
      view="exam"
      onBack={onClose}
      onCloseGesture={changed ? undefined : onClose}
      saving={saving}
    >
      <ExamSheetTitle
        id={headingId}
        title={`${exam.name} score`}
        detail={savedExamDayText(exam.date, today)}
        closing={!saving}
        onClose={onClose}
      />
      <form className="dialog-column" aria-busy={saving} noValidate onSubmit={submit}>
        <div className="dialog-scroll grid gap-4">
          <ScoreKindField kind={typed.kind} onChange={(kind) => change({ kind })} />
          <div>
            <div className="flex items-end gap-3">
              <AmountField
                key={typed.kind}
                ref={scoreField}
                label={percent ? 'Percent' : 'Your score'}
                value={amounts.score}
                readOnly={saving}
                onChange={(value) => change(percent ? { percent: value } : { points: value })}
                {...describe('score')}
              />
              <span aria-hidden="true" className="pb-3 text-muted sm:pb-4">
                {percent ? '%' : 'of'}
              </span>
              {!percent && (
                <AmountField
                  ref={totalField}
                  label="Total"
                  value={typed.total}
                  readOnly={saving}
                  onChange={(total) => change({ total })}
                  {...describe('total')}
                />
              )}
            </div>
            {problem && (
              <FieldWarning id={problemId} className="mt-2">
                {problem.message}
              </FieldWarning>
            )}
          </div>
        </div>
        <div className="pinned-sheet-actions grid min-w-0 gap-4">
          {writeUnconfirmed(save.error) && <ProblemMessage>{saveProblem(save.error)}</ProblemMessage>}
          <div className="flex flex-wrap gap-2">
            <FocusKeepingButton className={`${secondaryButton} ${pairedButton}`} unavailable={saving} onClick={onClose}>
              Cancel
            </FocusKeepingButton>
            <FocusKeepingButton
              type="submit"
              className={`${indigoGlassButton} ${pairedButton}`}
              unavailable={!filled || saving}
            >
              {saving ? 'Saving…' : 'Save score'}
            </FocusKeepingButton>
          </div>
        </div>
      </form>
    </DeckActionModal>
  );
}

function saveProblem(error: Error) {
  if (error instanceof ExamFailure && error.reason === 'INVALID_RESULT')
    return 'We couldn’t save this score. Check it and try again.';
  return 'We couldn’t confirm the save. Check your connection and try again.';
}

function ScoreKindField({ kind, onChange }: Readonly<{ kind: ScoreKind; onChange: (kind: ScoreKind) => void }>) {
  const group = useId();
  const options = useRef<HTMLDivElement>(null);
  useActionFrame(options);
  return (
    <div
      ref={options}
      role="radiogroup"
      aria-label="Score type"
      className={`${segmentedControl} grid min-w-0 grid-cols-2`}
    >
      {scoreKinds.map((option) => (
        <label key={option} className={segmentedRadioOption}>
          <input
            type="radio"
            name={group}
            className="sr-only"
            checked={option === kind}
            onChange={() => onChange(option)}
          />
          <span className="min-w-0">{scoreKindLabels[option]}</span>
        </label>
      ))}
    </div>
  );
}

function AmountField({
  ref,
  label,
  value,
  readOnly,
  onChange,
  ...described
}: Readonly<{
  ref: Ref<HTMLInputElement>;
  label: string;
  value: string;
  readOnly: boolean;
  onChange: (value: string) => void;
  'aria-invalid'?: boolean;
  'aria-describedby'?: string;
}>) {
  return (
    <label className="grid min-w-0 flex-1 gap-1 text-label font-semibold sm:gap-2">
      {label}
      <input
        {...described}
        ref={ref}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        value={value}
        readOnly={readOnly}
        className={`text-entry-field py-2 font-normal tabular-nums sm:py-3 ${described['aria-invalid'] ? invalidFieldStyle : ''}`}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}
