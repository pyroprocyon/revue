import { Zap } from 'lucide-react';
import { useId } from 'react';
import { NextReviewPanel } from './NextReviewPanel';
import { RatingTag } from './ratings';

export function SampleCard() {
  const captionId = useId();
  return (
    <figure
      aria-labelledby={captionId}
      className="pearl-card-finish pearl-card-elevated landing-sample-card relative min-w-0 rounded-card"
    >
      <figcaption
        id={captionId}
        className="status-pill-compact flex w-fit bg-accent-soft text-support font-bold text-accent-strong"
      >
        Sample card
      </figcaption>
      <span
        aria-hidden="true"
        className="sample-leaf sample-leaf-lavender landing-sample-leaf landing-sample-leaf-lavender"
      />
      <span aria-hidden="true" className="sample-leaf sample-leaf-blue landing-sample-leaf landing-sample-leaf-blue" />
      <p className="landing-sample-question font-extrabold tracking-tight text-balance">
        Why do we see lightning before hearing thunder?
      </p>
      <div className="landing-sample-answer border-t border-accent/14">
        <p className="text-support text-muted">Answer</p>
        <p className="landing-sample-answer-text font-bold tracking-tight text-pretty">
          Light travels much faster than sound.
        </p>
      </div>
      <div className="landing-sample-rating">
        <RatingTag rating="hard" icon={Zap} />
      </div>
      <NextReviewPanel label="Comes back" when="Tomorrow" note="Example schedule" />
    </figure>
  );
}
