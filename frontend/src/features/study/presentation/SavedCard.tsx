import { useEffect, useId, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import type { RatingRequest, StudyCard } from '../application/reviews';
import { FlashCard } from './FlashCard';
import { indigoGlassButton, neutralOutlineButton } from '../../../shared/ui/buttonStyles';

type Props = {
  card: StudyCard;
  position: { index: number; total: number };
  renderControls: (mode: RatingRequest['attemptMode']) => ReactNode;
};

type Attempt = { mode: 'ANSWERED'; answer: string } | { mode: 'SHOWN' };

const compactRevealButton = 'min-w-0 grow basis-30 px-2.5! text-label! leading-tight!';
const MAX_LEARNER_ANSWER = 175;
const DRAFT_COUNT_THRESHOLD = 150;

/** A saved attempt uses the same flip as the trial; rereading never changes its original mode or draft. */
export function SavedCard({ card, position, renderControls }: Readonly<Props>) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [draft, setDraft] = useState('');
  const [pasteTooLong, setPasteTooLong] = useState(false);
  const revealFrame = useRef<number | null>(null);
  const draftFeedbackId = useId();
  const learnerAnswer = attempt?.mode === 'ANSWERED' ? attempt.answer : '';
  const showDraftCount = !pasteTooLong && draft.length >= DRAFT_COUNT_THRESHOLD;

  useEffect(
    () => () => {
      if (revealFrame.current !== null) cancelAnimationFrame(revealFrame.current);
    },
    [],
  );

  function revealAfterFeedback(button: HTMLButtonElement, nextAttempt: Attempt, reveal: () => void) {
    if (revealFrame.current !== null) return;
    if (nextAttempt.mode === 'SHOWN') {
      setAttempt(nextAttempt);
      reveal();
      return;
    }

    button.setAttribute('aria-busy', 'true');
    // Give the pressed state a frame before fitting the answer and moving focus.
    revealFrame.current = requestAnimationFrame(() => {
      revealFrame.current = requestAnimationFrame(() => {
        revealFrame.current = null;
        button.removeAttribute('aria-busy');
        if (button.closest('[inert]')) return;
        setAttempt(nextAttempt);
        reveal();
      });
    });
  }

  function pasteDraft(event: ClipboardEvent<HTMLTextAreaElement>) {
    const { value, selectionStart, selectionEnd } = event.currentTarget;
    const pasted = event.clipboardData.getData('text/plain').replace(/\r\n?/g, '\n');
    const keptLength = value.length - (selectionEnd - selectionStart);
    if (keptLength + pasted.length > MAX_LEARNER_ANSWER) {
      event.preventDefault();
      setPasteTooLong(true);
    }
  }
  return (
    <FlashCard
      card={card}
      publisherName={card.publisherName}
      showRecallHint={false}
      savedReview
      position={position}
      learnerAnswer={learnerAnswer}
      questionDetails={
        <details className="tonal-control-gradient rounded-control border border-line bg-accent-soft px-3 text-left">
          <summary className="review-draft-toggle pressable flex min-h-12 cursor-pointer list-none items-center justify-between gap-2 text-label font-semibold text-accent">
            <span>
              Write an answer <span className="font-normal">(optional)</span>
            </span>
            {showDraftCount && (
              <span
                aria-hidden="true"
                className="review-draft-mobile-count ms-auto hidden shrink-0 whitespace-nowrap text-support font-normal text-muted"
              >
                {draft.length} / {MAX_LEARNER_ANSWER}
              </span>
            )}
            <span className="draft-icon" aria-hidden="true" />
          </summary>
          <div className="review-draft-field mb-3">
            <div className="review-draft-size" aria-hidden="true">
              {draft + '\u200b'}
            </div>
            <textarea
              aria-label="Your answer (optional)"
              aria-describedby={pasteTooLong || showDraftCount ? draftFeedbackId : undefined}
              value={draft}
              maxLength={MAX_LEARNER_ANSWER}
              onChange={(event) => {
                const value = event.currentTarget.value;
                if (value.length <= MAX_LEARNER_ANSWER) setDraft(value);
                setPasteTooLong(false);
              }}
              onPaste={pasteDraft}
              rows={2}
              className="review-draft"
            />
          </div>
          {pasteTooLong ? (
            <output id={draftFeedbackId} className="mb-3 block text-support text-missed">
              Shorten the pasted text to fit {MAX_LEARNER_ANSWER} characters.
            </output>
          ) : (
            showDraftCount && (
              <p id={draftFeedbackId} className="mb-3 text-support text-muted max-sm:sr-only">
                {draft.length} of {MAX_LEARNER_ANSWER} characters
              </p>
            )
          )}
        </details>
      }
      renderRevealActions={(reveal) => (
        <div className="flex flex-wrap gap-1.5">
          <button
            type="button"
            onClick={({ currentTarget }) =>
              revealAfterFeedback(currentTarget, { mode: 'ANSWERED', answer: draft.trim() }, reveal)
            }
            className={`${indigoGlassButton} ${compactRevealButton}`}
          >
            Show answer
          </button>
          <button
            type="button"
            onClick={({ currentTarget }) => revealAfterFeedback(currentTarget, { mode: 'SHOWN' }, reveal)}
            className={`${neutralOutlineButton} ${compactRevealButton}`}
          >
            I don’t know
          </button>
        </div>
      )}
      ratingControls={attempt === null ? null : renderControls(attempt.mode)}
    />
  );
}
