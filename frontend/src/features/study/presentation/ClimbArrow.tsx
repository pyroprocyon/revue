import { useId } from 'react';
import type { ClimbChange } from '../application/climb';

const SHAPES: Record<ClimbChange['way'], string> = {
  up: 'M24 5 42 24H32.5V43H15.5V24H6Z',
  down: 'M24 43 42 24H32.5V5H15.5V24H6Z',
  same: 'M8 13H40V20H8ZM8 28H40V35H8Z',
};

export function ClimbArrow({ way }: Pick<ClimbChange, 'way'>) {
  const id = useId();
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="climb-arrow">
      <linearGradient id={id} gradientUnits="userSpaceOnUse" x1="14" y1="4" x2="30" y2="46">
        {[1, 2, 3].map((step) => (
          <stop key={step} offset={(step - 1) / 2} style={{ stopColor: `var(--climb-arrow-${step})` }} />
        ))}
      </linearGradient>
      <path d={SHAPES[way]} fill={`url(#${id})`} stroke={`url(#${id})`} strokeWidth="5" strokeLinejoin="round" />
    </svg>
  );
}
