import { useId } from 'react';

/** The front shows a planet, because the Earth and the Sun would give the answer away. */
export function SkyPicture({ answer }: Readonly<{ answer: boolean }>) {
  return (
    <span aria-hidden="true" className="story-sky" data-answer={answer || undefined}>
      {answer ? <EarthAndSun /> : <RingedPlanet />}
    </span>
  );
}

function RingedPlanet() {
  const id = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 200 200">
      <defs>
        <linearGradient id={`${id}planet`} x1="0.2" y1="0" x2="0.75" y2="1">
          <stop stopColor="var(--planet-light)" />
          <stop offset="0.55" stopColor="var(--planet)" />
          <stop offset="1" stopColor="var(--planet-dark)" />
        </linearGradient>
        <linearGradient id={`${id}ring`}>
          <stop stopColor="var(--ring-start)" />
          <stop offset="1" stopColor="var(--ring-end)" />
        </linearGradient>
        <clipPath id={`${id}disc`}>
          <circle cx="104" cy="108" r="50" />
        </clipPath>
      </defs>
      <g fill="var(--sky-star)">
        <Star x={44} y={64} size={9} />
        <Star x={164} y={30} size={6} />
        <circle cx="18" cy="104" r="2" />
      </g>
      <g transform="rotate(-20 104 108)" fill="none" stroke={`url(#${id}ring)`} strokeWidth="9">
        <path d="M18 108A86 24 0 0 1 190 108" />
      </g>
      <circle cx="104" cy="108" r="50" fill={`url(#${id}planet)`} />
      <g clipPath={`url(#${id}disc)`} fill="none" stroke="var(--planet-light)" strokeWidth="7" opacity="0.35">
        <path d="M46 98Q98 100 150 62" />
        <path d="M56 146Q112 146 160 108" />
      </g>
      <g transform="rotate(-20 104 108)" fill="none" stroke={`url(#${id}ring)`} strokeWidth="9">
        <path d="M18 108A86 24 0 0 0 190 108" />
      </g>
    </svg>
  );
}

function EarthAndSun() {
  const id = useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 200 200">
      <defs>
        <radialGradient id={`${id}glow`}>
          <stop offset="0.35" stopColor="var(--sun)" stopOpacity="0.55" />
          <stop offset="1" stopColor="var(--sun)" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}sun`} x1="0" y1="1" x2="1" y2="0">
          <stop stopColor="var(--sun-deep)" />
          <stop offset="0.6" stopColor="var(--sun)" />
        </linearGradient>
        <clipPath id={`${id}earth`}>
          <circle cx="54" cy="54" r="15" />
        </clipPath>
      </defs>
      <circle cx="160" cy="40" r="96" fill={`url(#${id}glow)`} />
      <circle
        cx="160"
        cy="40"
        r="107"
        fill="none"
        stroke="var(--sky-orbit)"
        strokeWidth="2"
        strokeDasharray="2 8"
        strokeLinecap="round"
      />
      <circle cx="160" cy="40" r="52" fill={`url(#${id}sun)`} />
      <g className="story-earth">
        <circle cx="54" cy="54" r="15" fill="var(--earth-sea)" />
        <g clipPath={`url(#${id}earth)`} fill="var(--earth-land)">
          <path d="M40 46Q48 38 57 43Q56 51 48 52Q45 58 40 56Z" />
          <path d="M58 54Q68 50 71 58Q66 68 59 66Q55 60 58 54Z" />
        </g>
      </g>
    </svg>
  );
}

function Star({ x, y, size }: Readonly<{ x: number; y: number; size: number }>) {
  const waist = size * 0.22;
  return (
    <path
      transform={`translate(${x} ${y})`}
      d={`M0 ${-size}L${waist} ${-waist}L${size} 0L${waist} ${waist}L0 ${size}L${-waist} ${waist}L${-size} 0L${-waist} ${-waist}Z`}
    />
  );
}
