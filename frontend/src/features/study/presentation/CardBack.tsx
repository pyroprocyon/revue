import './card-back.css';
import { useId } from 'react';
import { HEART_BACK_CARD, HEART_FRONT_CARD } from '../../../shared/ui/heartShape';

const PANEL = { x: 8, y: 8, width: 109, height: 159, rx: 9 };
const WEAVE = { x: 11.5, y: 11.5, width: 102, height: 152, rx: 6.5 };

/** Sits inside an element with the `face-down-card` class, which gives it its colors. */
export function CardBack() {
  const id = useId();
  return (
    <svg viewBox="0 0 125 175" aria-hidden="true" className="card-back">
      <pattern
        id={`${id}-weave`}
        width="13"
        height="13"
        patternUnits="userSpaceOnUse"
        patternTransform="translate(62.5 87.5) rotate(45)"
      >
        <rect x="1.6" y="1.6" width="9.8" height="9.8" rx="2.6" className="card-back-stitch" />
      </pattern>
      <radialGradient id={`${id}-clearing`}>
        <stop offset=".62" className="card-back-clearing" />
        <stop offset="1" className="card-back-clearing" stopOpacity="0" />
      </radialGradient>
      <rect {...PANEL} className="card-back-panel" />
      <rect {...WEAVE} fill={`url(#${id}-weave)`} />
      <circle cx="62.5" cy="87.5" r="42" fill={`url(#${id}-clearing)`} />
      <rect {...PANEL} className="card-back-frame" />
      <g transform="translate(62.5 88) scale(2.15) translate(-18 -18.4)" className="card-back-heart">
        <path {...HEART_BACK_CARD} opacity=".55" />
        <path {...HEART_FRONT_CARD} />
      </g>
    </svg>
  );
}
