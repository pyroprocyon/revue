import { useQueryClient } from '@tanstack/react-query';
import { Pencil } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState } from 'react';
import { reviewKeys } from '../../../shared/cache/queryKeys';
import { textButton } from '../../../shared/ui/buttonStyles';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import type { ExamAces } from '../application/examAces';
import { choicesByTitle, type Exam, type ExamOverview } from '../application/exams';
import { ExamAcesByDeck } from './ExamAcesByDeck';
import { daysLeftText, examNoun, examTypeLabels, namedDecksText, savedExamDayText } from './examPresentation';
import { useExamAces } from './ExamProvider';
import { ExamSheetTitle, SheetRow } from './ExamResultSheet';

export function UpcomingExamSheet({
  username,
  overview: { today, choices },
  exam,
  focusesEdit,
  onEdit,
  onChangedElsewhere,
  onClose,
}: Readonly<{
  username: string;
  overview: ExamOverview;
  exam: Exam;
  focusesEdit: boolean;
  onEdit: () => void;
  onChangedElsewhere: () => void;
  onClose: () => void;
}>) {
  const headingId = useId();
  const edit = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (focusesEdit) edit.current?.focus();
  }, [focusesEdit]);

  const client = useQueryClient();
  const { data: aces, isError, isFetching } = useExamAces(username, exam, onChangedElsewhere);
  const [retried, setRetried] = useState(false);
  const readAgain = () => {
    setRetried(true);
    // Today's own read sends a signed-out learner to sign in, and the exam may have changed in another tab.
    void client.invalidateQueries({ queryKey: reviewKeys.today(username) });
  };
  const content = useRef<HTMLDivElement>(null);
  const answered = aces !== undefined;
  useLayoutEffect(() => {
    if (retried && answered && document.activeElement === document.body) content.current?.focus();
  }, [retried, answered]);
  const covered = choicesByTitle(choices.filter(({ id }) => exam.covers.includes(id)));
  return (
    <DeckActionModal headingId={headingId} view="exams" onBack={onClose} onCloseGesture={onClose}>
      <ExamSheetTitle
        id={headingId}
        title={exam.name}
        detail={
          <span className="exam-facts">
            <span>{savedExamDayText(exam.date, today)}</span> <span>{examTypeLabels[exam.type]}</span>{' '}
            <span className="font-semibold text-ink">{daysLeftText(exam.daysLeft)}</span>
          </span>
        }
        onClose={onClose}
      />
      <div ref={content} tabIndex={-1} className="dialog-scroll outline-none">
        {covered.length === 0 ? (
          <p className="text-label text-muted">Its decks aren’t in your Library anymore.</p>
        ) : (
          <>
            {!aces &&
              (isError || (retried && isFetching) ? (
                <LoadProblem retrying={isFetching} onRetry={readAgain} />
              ) : (
                <Loading />
              ))}
            {aces?.studyDone && <StudyDone {...aces.studyDone} />}
            {aces && !aces.studyDone && <ExamAcesByDeck aces={aces} exam={exam} choices={covered} today={today} />}
          </>
        )}
        <div className="action-group">
          <SheetRow
            ref={edit}
            icon={Pencil}
            label={`Edit ${examNoun(exam.type)}`}
            hint={aces?.studyDone ? namedDecksText(covered) : undefined}
            opensSheet
            onClick={onEdit}
          />
        </div>
      </div>
    </DeckActionModal>
  );
}

function Loading() {
  return (
    <WhenSlow>
      <LoadingStatus>Counting your Keepers…</LoadingStatus>
    </WhenSlow>
  );
}

function LoadProblem({ retrying, onRetry }: Readonly<{ retrying: boolean; onRetry: () => void }>) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <ProblemMessage>Your Keepers couldn’t load. Check your connection and try again.</ProblemMessage>
      <button
        type="button"
        className={`${textButton} -me-2 ms-auto`}
        aria-disabled={retrying}
        onClick={retrying ? undefined : onRetry}
      >
        {retrying ? 'Trying again…' : 'Try again'}
      </button>
    </div>
  );
}

function StudyDone({ cards, days }: NonNullable<ExamAces['studyDone']>) {
  if (cards === 0) return <p className="text-label text-muted">You haven’t reviewed these cards yet.</p>;
  return (
    <p className="text-label text-muted">
      <b className="font-semibold text-ink">
        {countText(cards)} {cardNoun(cards)} reviewed
      </b>{' '}
      over {countText(days)} {days === 1 ? 'day' : 'days'}
    </p>
  );
}
