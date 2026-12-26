import { useState } from 'react';
import { toast } from '../../../shared/ui/toast';
import {
  decksToPause,
  draftOf,
  type Exam,
  type ExamDraft,
  type ExamOverview,
  type ExamType,
  pastExams,
  upcomingExams,
} from '../application/exams';
import { ExamForm } from './ExamForm';
import { ExamList, hasResultSheet, type ExamListView } from './ExamList';
import { examTypeLabels } from './examPresentation';
import { useEarlyExamAces } from './ExamProvider';
import { ExamResultSheet, type ResultSheetButton } from './ExamResultSheet';
import { ExamScoreSheet } from './ExamScoreSheet';
import { PauseDecksSheet } from './PauseDecksSheet';
import { UpcomingExamSheet } from './UpcomingExamSheet';
import type { DueCards } from './pausePresentation';

/** `back` is the sheet that closing without saving returns to, and null for Today. */
export type ExamView =
  | ExamListView
  | { kind: 'new'; back: ExamListView | null }
  | { kind: 'edit'; saved: Exam; back: ExamView | null; movesDate?: boolean }
  | { kind: 'exam'; saved: Exam; back: ExamListView; returnFocusTo?: ResultSheetButton }
  | { kind: 'score'; saved: Exam; back: ExamView | null }
  | { kind: 'pause'; saved: Exam; back: ExamView | null };

export type ExamDialogsProps = Readonly<{
  username: string;
  overview: ExamOverview;
  dueCards: DueCards;
  view: ExamView;
  onViewChange: (view: ExamView | null) => void;
  newExam: ExamDraft;
  /** Keeps what was typed when the sheet closes by accident. */
  onNewExamChange: (draft: ExamDraft | undefined) => void;
}>;

export function ExamDialogs({
  username,
  overview,
  dueCards,
  view,
  onViewChange,
  newExam,
  onNewExamChange,
}: ExamDialogsProps) {
  const listed = view.kind === 'list' ? overview.exams : [];
  useEarlyExamAces(username, upcomingExams(listed)[0]);
  useEarlyExamAces(username, pastExams(listed).find(hasResultSheet));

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
        onClose={() => onViewChange(view.back)}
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
        movesDate={view.movesDate}
        onClose={() => onViewChange(view.back)}
        onSaved={() => finish('Changes saved.')}
        onRemoved={(type) => finish(`${examTypeLabels[type]} removed.`)}
        onChangedElsewhere={() => onViewChange(null)}
      />
    );
  }
  if (view.kind === 'exam') {
    const { saved, back } = view;
    const backTo = (returnFocusTo: ResultSheetButton) => ({ kind: 'exam', saved, back, returnFocusTo }) as const;
    const exam = latest(saved);
    if (exam.daysLeft >= 0)
      return (
        <UpcomingExamSheet
          key={saved.id}
          username={username}
          overview={overview}
          exam={exam}
          focusesEdit={view.returnFocusTo === 'edit'}
          onEdit={() => onViewChange({ kind: 'edit', saved, back: backTo('edit') })}
          onChangedElsewhere={() => onViewChange(null)}
          onClose={() => onViewChange(back)}
        />
      );
    const canPauseDecks = exam.type === 'EXAM' && exam.pauseAnswered !== undefined;
    return (
      <ExamResultSheet
        key={saved.id}
        username={username}
        exam={exam}
        today={overview.today}
        decks={canPauseDecks ? decksToPause(overview, exam).offered : []}
        dueCards={dueCards}
        returnFocusTo={view.returnFocusTo}
        onScore={() => onViewChange({ kind: 'score', saved, back: backTo('score') })}
        onEdit={() => onViewChange({ kind: 'edit', saved, back: backTo('edit') })}
        onChoosePaused={() => onViewChange({ kind: 'pause', saved, back: backTo('pause') })}
        onPaused={() => onViewChange(null)}
        onRemoved={() => finish('Result removed.')}
        onChangedElsewhere={() => onViewChange(null)}
        onClose={() => onViewChange(back)}
      />
    );
  }
  if (view.kind === 'pause') {
    return (
      <PauseDecksSheet
        key={view.saved.id}
        username={username}
        overview={overview}
        exam={latest(view.saved)}
        dueCards={dueCards}
        onPaused={() => onViewChange(null)}
        onChangedElsewhere={() => onViewChange(null)}
        onClose={() => onViewChange(view.back)}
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
    <ExamList
      overview={overview}
      view={view}
      onViewChange={onViewChange}
      onOpen={(saved, back) => onViewChange({ kind: hasSheet(saved) ? 'exam' : 'edit', saved, back })}
      onAdd={(back) => onViewChange({ kind: 'new', back })}
      onClose={() => onViewChange(null)}
    />
  );
}

/** A past exam from a server before results opens the form, as it did then. */
function hasSheet(exam: Exam) {
  return exam.daysLeft >= 0 || hasResultSheet(exam);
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
  movesDate?: boolean;
  onClose: () => void;
  onSaved: () => void;
  onRemoved: (type: ExamType) => void;
  onChangedElsewhere: () => void;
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
