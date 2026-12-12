import { disclosureRow } from '../../../shared/ui/Disclosure';
import { FieldHint } from '../../../shared/ui/FieldLayout';
import { TextareaMirror } from '../../../shared/ui/TextareaMirror';
import { useId, useRef, useState, type ClipboardEvent, type ReactNode } from 'react';
import type { RatingRequest, StudyCard } from '../application/reviews';
import { FlashCard } from './FlashCard';
import { useReviewDraftVisibility } from './useReviewDraftVisibility';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { indigoGlassButton, neutralOutlineButton } from '../../../shared/ui/buttonStyles';

type AttemptMode = RatingRequest['attemptMode'];

type Props = {
  card: StudyCard;
  position: { index: number; total: number };
  positionLabel?: string;
  renderControls: (mode: AttemptMode) => ReactNode;
  measuredControls?: ReactNode;
  renderRevealActions?: (showAnswer: (mode: AttemptMode) => void) => ReactNode;
};

type Attempt = { mode: 'ANSWERED'; answer: string } | { mode: 'SHOWN' };

export const compactRevealButton = 'min-w-0 grow basis-30 px-2.5! text-label! leading-tight!';
const MAX_LEARNER_ANSWER = 175;
const DRAFT_COUNT_THRESHOLD = 150;

/** A saved attempt uses the same flip as the trial; rereading never changes its original mode or draft. */
export function SavedCard({
  card,
  position,
  positionLabel,
  renderControls,
  measuredControls,
  renderRevealActions,
}: Readonly<Props>) {
  const [attempt, setAttempt] = useState<Attempt | null>(null);
  const [draft, setDraft] = useState('');
  const [pasteTooLong, setPasteTooLong] = useState(false);
  const draftFeedbackId = useId();
  const editorRef = useRef<HTMLDetailsElement>(null);
  const [startsOpen] = useState(() => window.matchMedia?.('(width >= 40rem) and (height >= 52rem)').matches ?? false);
  const learnerAnswer = attempt?.mode === 'ANSWERED' ? attempt.answer : '';
  const showDraftCount = !pasteTooLong && draft.length >= DRAFT_COUNT_THRESHOLD;
  useReviewDraftVisibility(editorRef, attempt === null);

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
      positionLabel={positionLabel}
      measuredControls={measuredControls}
      learnerAnswer={learnerAnswer}
      questionDetails={
        <details
          ref={editorRef}
          open={startsOpen}
          className="review-draft-panel tonal-control-gradient rounded-control border border-line bg-accent-soft text-left"
        >
          <summary
            className={`review-draft-toggle pressable ${disclosureRow} list-none justify-between gap-2 text-label font-semibold text-accent`}
          >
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
          <div className="review-draft-field mb-field-warning">
            <TextareaMirror className="review-draft-size" text={draft} />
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
            <output id={draftFeedbackId} className="mb-3 block">
              <InlineWarning>Shorten the pasted text to fit {MAX_LEARNER_ANSWER} characters.</InlineWarning>
            </output>
          ) : (
            showDraftCount && (
              <FieldHint id={draftFeedbackId} className="mb-3 max-sm:sr-only">
                {draft.length} of {MAX_LEARNER_ANSWER} characters
              </FieldHint>
            )
          )}
        </details>
      }
      renderRevealActions={(reveal) => {
        const showAnswer = (mode: AttemptMode) => {
          setAttempt(mode === 'ANSWERED' ? { mode, answer: draft.trim() } : { mode });
          reveal();
        };
        return (
          renderRevealActions?.(showAnswer) ?? (
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => showAnswer('SHOWN')}
                className={`${neutralOutlineButton} ${compactRevealButton}`}
              >
                I don’t know
              </button>
              <button
                type="button"
                onClick={() => showAnswer('ANSWERED')}
                className={`${indigoGlassButton} ${compactRevealButton}`}
              >
                Show answer
              </button>
            </div>
          )
        );
      }}
      ratingControls={attempt === null ? null : renderControls(attempt.mode)}
    />
  );
}
