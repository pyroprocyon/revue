import { useId } from 'react';
import { NextReviewPanel } from './NextReviewPanel';
import { RatingTag } from './ratings';

/**
 * An illustrative card built from the trial's own parts: the rating tag and the next-review
 * panel. Nothing in it is a control, and "Example schedule" says the interval is only an example,
 * because real intervals depend on each student's history.
 */
export function SampleCard() {
  const captionId = useId();
  return (
    <figure
      aria-labelledby={captionId}
      className="landing-sample-card grid min-w-0 gap-3 rounded-card border border-accent/14 bg-linear-160 from-accent-soft to-surface to-65% shadow-card sm:gap-4 lg:gap-5"
    >
      <figcaption
        id={captionId}
        className="landing-sample-label status-pill inline-flex w-fit bg-accent-soft text-sm font-semibold text-accent-strong"
      >
        Sample card
      </figcaption>
      <div className="grid gap-2.5 sm:gap-3">
        <p className="text-[clamp(1.375rem,6.2vw,1.5rem)] leading-[1.12] font-extrabold tracking-[-0.03em] text-balance sm:text-[clamp(1.8rem,5vw,2.5rem)] lg:text-[1.9375rem]">
          Who wrote Noli Me Tangere?
        </p>
        <div className="landing-sample-answer grid gap-0.5 border-t border-accent/14 pt-2 sm:pt-2.5 lg:pt-3">
          <p className="text-sm font-semibold text-muted">Answer</p>
          <p className="text-xl/6 font-bold text-accent-strong sm:text-2xl/7">José Rizal</p>
        </div>
      </div>
      <div className="grid gap-2.5 text-label">
        <div>
          <RatingTag rating="hard" />
        </div>
        <NextReviewPanel label="Comes back" when="Tomorrow" note="Example schedule" />
      </div>
    </figure>
  );
}
