import { CalendarPlus } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import type { SavedCopy } from '../../../shared/navigation/routeState';
import { reviewTopic } from '../../../shared/navigation/paths';
import { randomUuid } from '../../../shared/randomUuid';
import { indigoGlassButton, pairedButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { DeckActionMenuHeading, DeckActionMenuPicture, DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { toast } from '../../../shared/ui/toast';
import { ExamFailure } from '../application/exams';
import { dateFormat } from './dateFormat';
import { onceDrawn } from './drawnAheadTiming';
import { useSaveExam } from './ExamProvider';
import { TestDateTile } from './TestDateTile';

const weekdayText = dateFormat({ weekday: 'long' });

export type LinkedExamOfferProps = Readonly<{
  username: string;
  deck: Readonly<{ id: string; title: string }>;
  cardCount: number;
  test: NonNullable<SavedCopy['test']>;
  onClose: () => void;
}>;

/** Asks once, over a copy that was just saved, whether the date on its link is this student's test too. */
export function LinkedExamOffer({ username, deck, cardCount, test, onClose }: LinkedExamOfferProps) {
  const headingId = useId();
  const textId = useId();
  const [examId] = useState(randomUuid);
  // On a first visit the page stands still while the deck is drawn, and the sheet would slide in meanwhile.
  const [deckDrawn, setDeckDrawn] = useState(false);
  useEffect(() => onceDrawn(() => setDeckDrawn(true)), []);
  const save = useSaveExam(username, () => {
    onClose();
    toast.show({ tone: 'success', title: `${test.type === 'QUIZ' ? 'Quiz' : 'Exam'} added.` });
  });
  const addExam = () =>
    save.mutate({
      id: examId,
      name: deck.title,
      date: test.date,
      type: test.type,
      covers: [reviewTopic('deck', deck.id)],
      dateFromLink: true,
    });

  return (
    <DeckActionModal
      open={deckDrawn}
      headingId={headingId}
      descriptionId={textId}
      view="menu"
      onBack={onClose}
      onCloseGesture={onClose}
      saving={save.isPending}
    >
      <OfferContent
        headingId={headingId}
        textId={textId}
        deck={deck}
        cardCount={cardCount}
        test={test}
        saving={save.isPending}
        problem={save.isError ? addProblem(save.error) : null}
        onAdd={addExam}
        onClose={onClose}
      />
    </DeckActionModal>
  );
}

type OfferContentProps = Readonly<{
  headingId?: string;
  textId?: string;
  deck: Readonly<{ title: string }>;
  cardCount: number;
  test: LinkedExamOfferProps['test'];
  saving: boolean;
  problem: string | null;
  onAdd: () => void;
  onClose: () => void;
}>;

function OfferContent({
  headingId,
  textId,
  deck,
  cardCount,
  test,
  saving,
  problem,
  onAdd,
  onClose,
}: OfferContentProps) {
  const noun = test.type === 'QUIZ' ? 'quiz' : 'exam';
  return (
    <>
      <DeckActionMenuHeading
        headingId={headingId}
        title={`${countText(cardCount)} ${cardNoun(cardCount)} saved`}
        detail={`${deck.title} is in your Library`}
        closeLabel="Close"
        onClose={onClose}
      />
      <div id={textId}>
        <div className="flex items-center gap-3">
          <TestDateTile date={test.date} />
          <div className="min-w-0">
            <h3 className="text-section font-bold tracking-tight">Is this your {noun} too?</h3>
            <p className="text-label font-medium text-muted">{timeLeftText(test)}</p>
          </div>
        </div>
        <p className="mt-3 text-label text-pretty text-muted">
          Add it and Today counts down the days. It’s named after this deck.
        </p>
      </div>
      {problem && <ProblemMessage className="mt-3">{problem}</ProblemMessage>}
      <div className="mt-4 flex flex-wrap gap-2" aria-busy={saving}>
        <FocusKeepingButton unavailable={saving} className={`${secondaryButton} ${pairedButton}`} onClick={onClose}>
          Not now
        </FocusKeepingButton>
        <FocusKeepingButton unavailable={saving} className={`${indigoGlassButton} ${pairedButton}`} onClick={onAdd}>
          <CalendarPlus aria-hidden="true" className="size-5 shrink-0" />
          {saving ? 'Adding…' : `Add ${noun}`}
        </FocusKeepingButton>
      </div>
    </>
  );
}

export type ExamPictureProps = Pick<OfferContentProps, 'deck' | 'cardCount' | 'test'>;

const doNothing = () => undefined;

/** The sheet for `DrawnAhead`, before the copy is saved. */
export function LinkedExamOfferPicture(offer: ExamPictureProps) {
  return (
    <DeckActionMenuPicture>
      <OfferContent {...offer} saving={false} problem={null} onAdd={doNothing} onClose={doNothing} />
    </DeckActionMenuPicture>
  );
}

function timeLeftText({ date, daysLeft }: LinkedExamOfferProps['test']) {
  if (daysLeft === 0) return 'Today';
  if (daysLeft === 1) return 'Tomorrow';
  return `${weekdayText(date)} · ${daysLeft} days left`;
}

function addProblem(error: Error) {
  const reason = error instanceof ExamFailure ? error.reason : 'unknown';
  if (reason === 'INVALID_DATE') return 'This date has passed, so it can’t be added.';
  if (reason === 'DECK_UNAVAILABLE') return 'This deck is no longer in your Library.';
  if (reason === 'EXAM_LIMIT') {
    return 'You’ve reached the limit of saved quizzes and exams. Remove one from Today, then add this one there.';
  }
  return 'We couldn’t confirm the save. Check your connection and try again.';
}
