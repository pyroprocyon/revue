import { useId } from 'react';
import { HEART_BACK_CARD, HEART_FRONT_CARD, HEART_VIEW_BOX } from './heartShape';

/** Inline so a newly mounted header never waits for image loading or decoding. */
export function BrandMark({ className = 'size-8' }: Readonly<{ className?: string }>) {
  const id = useId();
  const coral = `${id}-coral`;
  const indigo = `${id}-indigo`;
  // BrandMark.test.tsx keeps this artwork in sync with public/favicon.svg. The header crops its empty margin.
  return (
    <svg aria-hidden="true" focusable="false" width={32} height={32} viewBox={HEART_VIEW_BOX} className={className}>
      <defs>
        <linearGradient id={coral} gradientUnits="userSpaceOnUse" x1="18.42" y1="19.36" x2="29.23" y2="11.79">
          <stop offset="0" className="[stop-color:var(--logo-coral-start)]" />
          <stop offset="1" className="[stop-color:var(--logo-coral-end)]" />
        </linearGradient>
        <linearGradient id={indigo} gradientUnits="userSpaceOnUse" x1="9.4" y1="9.16" x2="19.59" y2="23.72">
          <stop offset="0" className="[stop-color:var(--logo-indigo-start)]" />
          <stop offset="1" className="[stop-color:var(--logo-indigo-end)]" />
        </linearGradient>
      </defs>
      <path {...HEART_BACK_CARD} fill={`url(#${coral})`} />
      <path {...HEART_FRONT_CARD} fill={`url(#${indigo})`} />
    </svg>
  );
}
