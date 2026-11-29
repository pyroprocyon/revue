import { useId } from 'react';
import { chip } from '../../../shared/ui/buttonStyles';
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
      className="grid min-w-0 gap-3 rounded-card border border-accent/14 bg-linear-160 from-accent-soft to-surface to-65% p-compact-gutter shadow-card sm:gap-4 sm:p-[clamp(1.25rem,3.2vw,1.75rem)] lg:gap-5 lg:p-6"
    >
      <figcaption id={captionId} className={`${chip} w-fit px-2 py-0.5 text-sm lg:px-3 lg:py-1`}>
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
