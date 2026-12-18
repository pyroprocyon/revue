import { ChevronRight, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { textButton } from '../../../shared/ui/buttonStyles';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { toast } from '../../../shared/ui/toast';
import {
  canAddExam,
  pastExams,
  upcomingExams,
  type Exam,
  type ExamDraft,
  type ExamOverview,
  type ExamType,
} from '../application/exams';
import { ExamDaysLeft } from './ExamDaysLeft';
import { ExamForm, ExamSheetHeading } from './ExamForm';
import { examListTitle, examTypeLabels, savedExamDayText } from './examPresentation';

export type ExamView = { kind: 'list' } | { kind: 'new'; fromList: boolean } | { kind: 'edit'; saved: Exam };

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
        onClose={() => onViewChange({ kind: 'list' })}
        onSaved={() => finish('Changes saved.')}
        onRemoved={(type) => finish(`${examTypeLabels[type]} removed.`)}
      />
    );
  }
  return (
    <YourExams
      overview={overview}
      onEdit={(saved) => onViewChange({ kind: 'edit', saved })}
      onAdd={() => onViewChange({ kind: 'new', fromList: true })}
      onClose={() => onViewChange(null)}
    />
  );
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
  onClose: () => void;
  onSaved: () => void;
  onRemoved: (type: ExamType) => void;
}>) {
  const [changes, setChanges] = useState<Partial<ExamDraft>>({});
  const latest = form.overview.exams.find((exam) => exam.id === saved.id) ?? saved;
  const { daysLeft: _, ...latestDraft } = latest;
  return (
    <ExamForm
      {...form}
      saved={latest}
      onRemoved={() => onRemoved(latest.type)}
      draft={{ ...latestDraft, ...changes }}
      onDraftChange={(fields) => setChanges((earlier) => ({ ...earlier, ...fields }))}
    />
  );
}

function YourExams({
  overview,
  onEdit,
  onAdd,
  onClose,
}: Readonly<{ overview: ExamOverview; onEdit: (exam: Exam) => void; onAdd: () => void; onClose: () => void }>) {
  const headingId = useId();
  const pastHeadingId = useId();
  const upcoming = upcomingExams(overview.exams);
  const past = pastExams(overview.exams);
  return (
    <DeckActionModal headingId={headingId} view="exams" onBack={onClose} onCloseGesture={onClose}>
      <ExamSheetHeading id={headingId} title={examListTitle} onClose={onClose} />
      {upcoming.length > 0 && (
        <ExamRows labelledBy={headingId} exams={upcoming} today={overview.today} onEdit={onEdit} />
      )}
      {past.length > 0 && (
        <section className={upcoming.length > 0 ? 'mt-5' : undefined}>
          <h3 id={pastHeadingId} className="mb-2 text-label font-semibold text-muted">
            Past
          </h3>
          <ExamRows labelledBy={pastHeadingId} exams={past} today={overview.today} onEdit={onEdit} />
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
  onEdit,
}: Readonly<{ labelledBy: string; exams: readonly Exam[]; today: string; onEdit: (exam: Exam) => void }>) {
  return (
    <ul aria-labelledby={labelledBy} className="action-group mt-0! divide-y divide-line">
      {exams.map((exam) => {
        const past = exam.daysLeft < 0;
        return (
          <li key={exam.id}>
            <button type="button" className="action-row list-row-two-line" onClick={() => onEdit(exam)}>
              <span className="flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3">
                <span className="grid min-w-0 gap-0.5">
                  <span className={`wrap-anywhere ${past ? 'text-muted' : ''}`}>{exam.name}</span>
                  <span className="text-label font-normal text-muted">
                    {savedExamDayText(exam.date, today)} · {examTypeLabels[exam.type]}
                  </span>
                </span>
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
