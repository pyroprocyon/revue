import { ChevronRight, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { textButton } from '../../../shared/ui/buttonStyles';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { toast } from '../../../shared/ui/toast';
import {
  canAddExam,
  draftOf,
  pastExams,
  upcomingExams,
  type Exam,
  type ExamDraft,
  type ExamOverview,
  type ExamType,
} from '../application/exams';
import { ExamDaysLeft } from './ExamDaysLeft';
import { ExamForm, ExamSheetHeading } from './ExamForm';
import { examDayAndTypeText, examListTitle, examResultText, examTypeLabels } from './examPresentation';
import { ExamResultSheet, type ResultSheetButton } from './ExamResultSheet';
import { ExamScoreSheet } from './ExamScoreSheet';

/** `back` is the sheet that closing without saving returns to, and null for Today. */
export type ExamView =
  | { kind: 'list' }
  | { kind: 'new'; fromList: boolean }
  | { kind: 'edit'; saved: Exam; back: ExamView | null; title?: string }
  | { kind: 'result'; saved: Exam; returnFocusTo?: ResultSheetButton }
  | { kind: 'score'; saved: Exam; back: ExamView | null };

export type ExamDialogsProps = Readonly<{
  username: string;
  overview: ExamOverview;
  view: ExamView;
  onViewChange: (view: ExamView | null) => void;
  newExam: ExamDraft;
  /** Keeps what was typed when the sheet closes by accident. */
  onNewExamChange: (draft: ExamDraft | undefined) => void;
}>;

export function ExamDialogs({ username, overview, view, onViewChange, newExam, onNewExamChange }: ExamDialogsProps) {
  /** Returning to the list would put the message on top of it. */
  function finish(title: string) {
    toast.show({ tone: 'success', title });
    onViewChange(null);
  }

  function latest(saved: Exam) {
    return overview.exams.find((exam) => exam.id === saved.id) ?? saved;
  }

  if (view.kind === 'new') {
    return (
      <ExamForm
        username={username}
        overview={overview}
        draft={newExam}
        onDraftChange={(fields) => onNewExamChange({ ...newExam, ...fields })}
        onClose={() => onViewChange(view.fromList ? { kind: 'list' } : null)}
        onSaved={() => {
          onNewExamChange(undefined);
          finish(`${examTypeLabels[newExam.type ?? 'EXAM']} saved.`);
        }}
      />
    );
  }
  if (view.kind === 'edit') {
    return (
      <EditExam
        key={view.saved.id}
        username={username}
        overview={overview}
        saved={view.saved}
        title={view.title}
        onClose={() => onViewChange(view.back)}
        onSaved={() => finish('Changes saved.')}
        onRemoved={(type) => finish(`${examTypeLabels[type]} removed.`)}
      />
    );
  }
  if (view.kind === 'result') {
    const { saved } = view;
    const backTo = (returnFocusTo: ResultSheetButton) => ({ kind: 'result', saved, returnFocusTo }) as const;
    return (
      <ExamResultSheet
        key={saved.id}
        username={username}
        exam={latest(saved)}
        today={overview.today}
        returnFocusTo={view.returnFocusTo}
        onScore={() => onViewChange({ kind: 'score', saved, back: backTo('score') })}
        onEdit={() => onViewChange({ kind: 'edit', saved, back: backTo('edit') })}
        onRemoved={() => finish('Result removed.')}
        onChangedElsewhere={() => onViewChange(null)}
        onClose={() => onViewChange({ kind: 'list' })}
      />
    );
  }
  if (view.kind === 'score') {
    return (
      <ExamScoreSheet
        key={view.saved.id}
        username={username}
        exam={latest(view.saved)}
        today={overview.today}
        onSaved={() => finish('Score saved.')}
        onChangedElsewhere={() => onViewChange(null)}
        onClose={() => onViewChange(view.back)}
      />
    );
  }
  return (
    <YourExams
      overview={overview}
      onOpen={(saved) =>
        onViewChange(
          hasResultSheet(saved) ? { kind: 'result', saved } : { kind: 'edit', saved, back: { kind: 'list' } },
        )
      }
      onAdd={() => onViewChange({ kind: 'new', fromList: true })}
      onClose={() => onViewChange(null)}
    />
  );
}

/** A server from before results leaves out `result`, and its past exams open the form as they did then. */
function hasResultSheet(exam: Exam) {
  return exam.daysLeft < 0 && exam.result !== undefined;
}

/** Keeps only what the learner changed, so saving doesn't undo a change made on another device. */
function EditExam({
  saved,
  onRemoved,
  ...form
}: Readonly<{
  username: string;
  overview: ExamOverview;
  saved: Exam;
  title?: string;
  onClose: () => void;
  onSaved: () => void;
  onRemoved: (type: ExamType) => void;
}>) {
  const [changes, setChanges] = useState<Partial<ExamDraft>>({});
  const latest = form.overview.exams.find((exam) => exam.id === saved.id) ?? saved;
  return (
    <ExamForm
      {...form}
      saved={latest}
      onRemoved={() => onRemoved(latest.type)}
      draft={{ ...draftOf(latest), ...changes }}
      onDraftChange={(fields) => setChanges((earlier) => ({ ...earlier, ...fields }))}
    />
  );
}

function YourExams({
  overview,
  onOpen,
  onAdd,
  onClose,
}: Readonly<{ overview: ExamOverview; onOpen: (exam: Exam) => void; onAdd: () => void; onClose: () => void }>) {
  const headingId = useId();
  const pastHeadingId = useId();
  const upcoming = upcomingExams(overview.exams);
  const past = pastExams(overview.exams);
  return (
    <DeckActionModal headingId={headingId} view="exams" onBack={onClose} onCloseGesture={onClose}>
      <ExamSheetHeading id={headingId} title={examListTitle} onClose={onClose} />
      {upcoming.length > 0 && (
        <ExamRows labelledBy={headingId} exams={upcoming} today={overview.today} onOpen={onOpen} />
      )}
      {past.length > 0 && (
        <section className={upcoming.length > 0 ? 'mt-5' : undefined}>
          <h3 id={pastHeadingId} className="mb-2 text-label font-semibold text-muted">
            Past
          </h3>
          <ExamRows labelledBy={pastHeadingId} exams={past} today={overview.today} onOpen={onOpen} />
        </section>
      )}
      {canAddExam(overview) && (
        <div className="mt-3 -me-2 flex justify-end">
          <button type="button" className={textButton} onClick={onAdd}>
            <Plus aria-hidden="true" className="size-4" />
            Add a quiz or exam
          </button>
        </div>
      )}
    </DeckActionModal>
  );
}

function ExamRows({
  labelledBy,
  exams,
  today,
  onOpen,
}: Readonly<{ labelledBy: string; exams: readonly Exam[]; today: string; onOpen: (exam: Exam) => void }>) {
  return (
    <ul aria-labelledby={labelledBy} className="action-group mt-0! divide-y divide-line">
      {exams.map((exam) => {
        const past = exam.daysLeft < 0;
        return (
          <li key={exam.id}>
            <button type="button" className="action-row list-row-two-line" onClick={() => onOpen(exam)}>
              <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
                <span className="grid min-w-0 gap-0.5">
                  <span className={`wrap-anywhere ${past ? 'text-muted' : ''}`}>{exam.name}</span>
                  <span className="text-label font-normal text-muted">{examDayAndTypeText(exam, today)}</span>
                </span>
                {hasResultSheet(exam) && <PastResult exam={exam} />}
                {!past && (
                  <span className="text-label font-normal text-muted">
                    <ExamDaysLeft daysLeft={exam.daysLeft} />
                  </span>
                )}
              </span>
              <ChevronRight aria-hidden="true" className="size-[min(1.25rem,20px)] shrink-0 text-muted" />
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function PastResult({ exam }: Readonly<{ exam: Exam }>) {
  if (!exam.result) return <span className="text-label font-semibold text-accent">Add your result</span>;
  return <span className="text-label font-normal text-ink tabular-nums">{examResultText(exam.result)}</span>;
}
