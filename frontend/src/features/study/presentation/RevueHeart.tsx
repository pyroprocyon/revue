import { useId } from 'react';
import { HEART_BACK_CARD, HEART_FRONT_CARD, HEART_VIEW_BOX } from '../../../shared/ui/heartShape';

export function HeartMark({ className }: Readonly<{ className: string }>) {
  return (
    <svg aria-hidden="true" viewBox={HEART_VIEW_BOX} className={className} fill="currentColor">
      <path {...HEART_BACK_CARD} opacity=".72" />
      <path {...HEART_FRONT_CARD} />
    </svg>
  );
}

export function DiamondLineHeart() {
  const id = useId();
  const diamondLine = { stroke: `url(#${id}-line)`, strokeWidth: 1.1, fill: 'var(--diamond-line)', fillOpacity: 1 / 3 };
  return (
    <svg aria-hidden="true" viewBox="3.6 6 28.8 23.8">
      <linearGradient id={`${id}-line`} x2="1" y2="1">
        <stop stopColor="var(--diamond-line-light)" />
        <stop offset=".5" stopColor="var(--diamond-line)" />
        <stop offset="1" stopColor="var(--diamond-line-dark)" />
      </linearGradient>
      <mask id={`${id}-behind`} maskUnits="userSpaceOnUse" x="0" y="0" width="40" height="40">
        <rect width="40" height="40" fill="var(--plate-ink)" />
        <path {...HEART_FRONT_CARD} />
      </mask>
      <g mask={`url(#${id}-behind)`}>
        <path {...HEART_BACK_CARD} {...diamondLine} />
      </g>
      <path {...HEART_FRONT_CARD} {...diamondLine} />
    </svg>
  );
}
