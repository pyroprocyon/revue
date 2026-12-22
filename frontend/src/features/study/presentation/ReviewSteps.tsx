import './review-steps.css';
import { Orbit, RotateCw } from 'lucide-react';
import type { ReactNode } from 'react';
import { RATINGS, RATINGS_IN_ORDER, RecallMeter, type Rating } from './ratings';

export const REVIEW_STEPS_TITLE = 'How spaced repetition works';
export const REVIEW_STEPS_INTRO = 'You revisit cards after a break. Your rating helps decide how long to wait.';

/** The middle of the range the scheduler gives a new card after its first rating: 2 to 6 days for Good, 12 to 21 for Easy. */
const FIRST_WAITS: ReadonlyArray<readonly [Rating, string]> = [
  ['hard', 'Tomorrow'],
  ['good', 'In 4 days'],
  ['easy', 'In 16 days'],
];

export function ReviewSteps() {
  return (
    <ol className="review-steps">
      <ReviewStep title="Answer from memory." text="Give yourself a moment before turning the card.">
        <div className="review-step-card rounded-inset">
          <span className="review-step-subject status-label">
            <Orbit size={16} className="shrink-0" />
            Astronomy
          </span>
          <p className="review-step-question text-balance">Why do we have leap years?</p>
          <span className="review-step-turn">
            Show answer
            <RotateCw size={20} className="shrink-0" />
          </span>
        </div>
      </ReviewStep>
      <ReviewStep title="Check and rate." text="Rate how well and how easily you remembered.">
        <div className="review-step-ratings">
          {RATINGS_IN_ORDER.map((rating) => (
            <p key={rating} className={`review-step-rating rounded-inset ${RATINGS[rating].paletteClass}`}>
              {RATINGS[rating].label}
              <RecallMeter rating={rating} />
            </p>
          ))}
        </div>
      </ReviewStep>
      <ReviewStep title="Practice again later." text="Hard cards come back sooner. Easy ones can wait.">
        <div className="review-step-waits">
          {FIRST_WAITS.map(([rating, wait]) => (
            <p key={rating} className={`review-step-wait rounded-inset ${RATINGS[rating].paletteClass}`}>
              <span className="font-bold">{RATINGS[rating].label}</span>
              <span>{wait}</span>
            </p>
          ))}
          <p className="text-micro text-muted">Example schedule</p>
        </div>
      </ReviewStep>
    </ol>
  );
}

function ReviewStep({ title, text, children }: Readonly<{ title: string; text: string; children: ReactNode }>) {
  return (
    <li className="review-step pearl-card rounded-card">
      <div aria-hidden="true" className="review-step-picture">
        {children}
      </div>
      <div className="min-w-0">
        <p className="review-step-title font-bold tracking-tight text-balance">{title}</p>
        <p className="review-step-text mt-1 text-muted">{text}</p>
      </div>
    </li>
  );
}
