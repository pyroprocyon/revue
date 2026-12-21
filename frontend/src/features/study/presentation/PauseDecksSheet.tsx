import { Pause } from 'lucide-react';
import { useId, useState } from 'react';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { countText } from '../../../shared/ui/cardCount';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { choicesByTitle, decksToPause, ExamFailure, type Exam, type ExamOverview } from '../application/exams';
import { DeckChoiceList } from './ExamDecks';
import { writeUnconfirmed } from './ExamProvider';
import { ExamSheetTitle } from './ExamResultSheet';
import { stayingText, type DueCards } from './pausePresentation';
import { usePauseDecks } from './usePauseDecks';

export function PauseDecksSheet({
  username,
  overview,
  exam,
  dueCards,
  onPaused,
  onChangedElsewhere,
  onClose,
}: Readonly<{
  username: string;
  overview: ExamOverview;
  exam: Exam;
  dueCards: DueCards;
  onPaused: () => void;
  onChangedElsewhere: () => void;
  onClose: () => void;
}>) {
  const headingId = useId();
  const [chosen, setChosen] = useState<readonly string[]>([]);
  const pause = usePauseDecks(username, { onDone: onPaused, onChangedElsewhere });
  const { offered, staying, stayingFor } = decksToPause(overview, exam);
  // The exams are read again before this sheet closes, and the paused decks would vanish from it.
  const decks = pause.isSuccess ? pause.variables.offered : choicesByTitle(offered);
  const paused = decks.filter((deck) => chosen.includes(deck.id));

  return (
    <DeckActionModal
      headingId={headingId}
      view="decks"
      onBack={onClose}
      onCloseGesture={onClose}
      saving={pause.isPending}
    >
      <ExamSheetTitle
        id={headingId}
        title="Pause decks"
        detail={exam.name}
        closing={!pause.isPending}
        onClose={onClose}
      />
      <p className="mb-3 text-label text-pretty">
        Paused decks leave Today until you resume them in Library. Cards due by then will be waiting.
      </p>
      {decks.length === 0 ? (
        <p className="mb-3 text-label text-muted">None of its decks can be paused anymore.</p>
      ) : (
        <DeckChoiceList
          titleId={headingId}
          choices={decks}
          covers={paused.map((deck) => deck.id)}
          hint={({ id, savedReviewer }) => {
            const due = dueCards.get(id) ?? 0;
            const dueText = due === 0 ? 'Nothing due today' : `${countText(due)} due today`;
            return savedReviewer ? `Saved reviewer · ${dueText}` : dueText;
          }}
          selectsAll
          footnote={
            staying.length > 0 && (
              <p className="mt-3 px-1 text-label text-pretty wrap-anywhere text-muted">
                {stayingText(staying, stayingFor)}
              </p>
            )
          }
          onChange={(next) => {
            if (!pause.isPending) setChosen(next);
          }}
        />
      )}
      <div aria-busy={pause.isPending} className="pinned-sheet-actions grid sm:flex sm:flex-wrap sm:justify-end">
        {writeUnconfirmed(pause.error) && (
          <ProblemMessage className="mb-3 sm:basis-full">{pauseProblem(pause.error)}</ProblemMessage>
        )}
        <FocusKeepingButton
          className={indigoGlassButton}
          unavailable={paused.length === 0 || pause.isPending}
          onClick={() => pause.mutate({ id: exam.id, offered: decks, paused })}
        >
          <Pause aria-hidden="true" className="size-5 shrink-0" />
          {pause.isPending ? 'Pausing…' : pauseLabel(paused.length)}
        </FocusKeepingButton>
      </div>
    </DeckActionModal>
  );
}

function pauseLabel(decks: number) {
  if (decks === 0) return 'Pause decks';
  return decks === 1 ? 'Pause 1 deck' : `Pause ${decks} decks`;
}

function pauseProblem(error: Error) {
  return error instanceof ExamFailure && error.reason === 'DECK_UNAVAILABLE'
    ? 'A deck you chose is no longer in your Library, so nothing was paused. Check the decks and try again.'
    : 'Your decks couldn’t be paused. Check your connection and try again.';
}
