import './day-card-hours.css';
import './day-card.css';
import { useId, type CSSProperties } from 'react';
import { countText } from '../../../shared/ui/cardCount';
import { DayCardHorizon } from './DayCardHorizon';
import { dayCardScene, type DayHour } from './dayCardScene';
import { STAR_OUTLINE, turnsAround } from './dayCardShapes';

const MIDDLE_X = 62.5;
const ORB_RADIUS = 33;
const SUN_POINTS = 16;
const SKY_BEAMS = 12;
const STARS = [
  { x: 20, y: 26, scale: 1 },
  { x: 103, y: 20, scale: 0.7 },
  { x: 110, y: 52, scale: 1 },
  { x: 14, y: 74, scale: 0.7 },
  { x: 109, y: 86, scale: 0.8 },
  { x: 24, y: 108, scale: 0.6 },
];

/** The card for one day of study. Everyone's Day 23 looks the same, because only the number of days chooses it. */
export function DayCard({ day }: Readonly<{ day: number }>) {
  const { hour, horizon } = dayCardScene(day);
  const skyId = useId();
  return (
    <div className="finish-card day-card" data-hour={hour.id} style={{ '--orb-y': hour.orbY } as CSSProperties}>
      <svg viewBox="0 0 125 175" aria-hidden="true">
        <linearGradient id={skyId} x2="0" y2="1">
          <stop stopColor="var(--sky-top)" />
          <stop offset=".45" stopColor="var(--sky-middle)" />
          <stop offset=".78" stopColor="var(--sky-low)" />
        </linearGradient>
        <rect width="125" height="175" fill={`url(#${skyId})`} />
        {hour.light === 'moon' ? <Stars behindPalms={horizon === 'palms'} /> : <SkyBeams y={hour.orbY} />}
        <g className="day-card-orb">
          {hour.light === 'moon' ? <Moon y={hour.orbY} shadowX={hour.shadowX} /> : <Sun y={hour.orbY} />}
        </g>
        <DayCardHorizon horizon={horizon} light={hour.light} />
        <path d="M0 142 Q40 132 125 140 V175 H0Z" fill="var(--day-ground)" />
      </svg>
      <div className="day-card-number" data-digits={countText(day).length}>
        <span>Day</span>
        <b>{countText(day)}</b>
      </div>
      <p className="day-card-name">{hour.name}</p>
    </div>
  );
}

type OrbProps = Readonly<{ y: DayHour['orbY'] }>;

function Sun({ y }: OrbProps) {
  const glowId = useId();
  const top = y - ORB_RADIUS;
  return (
    <>
      <radialGradient id={glowId}>
        <stop offset=".45" stopColor="var(--day-light)" stopOpacity=".7" />
        <stop offset="1" stopColor="var(--day-light)" stopOpacity="0" />
      </radialGradient>
      <circle cx={MIDDLE_X} cy={y} r="60" fill={`url(#${glowId})`} />
      <g className="day-card-rays-open" fill="var(--day-ray)">
        {turnsAround(SUN_POINTS).map((turn, index) => {
          const length = index % 2 === 0 ? 16 : 9;
          return (
            <path
              key={turn}
              transform={`rotate(${turn} ${MIDDLE_X} ${y})`}
              d={`M${MIDDLE_X - 5.6} ${top + 1} L${MIDDLE_X} ${top - length} L${MIDDLE_X + 5.6} ${top + 1}Z`}
            />
          );
        })}
        <circle cx={MIDDLE_X} cy={y} r={ORB_RADIUS + 1.6} />
      </g>
      <circle cx={MIDDLE_X} cy={y} r={ORB_RADIUS} fill="var(--day-light)" />
    </>
  );
}

function Moon({ y, shadowX }: OrbProps & Readonly<{ shadowX: number | null }>) {
  const discId = useId();
  const isFull = shadowX === null;
  return (
    <>
      <clipPath id={discId}>
        <circle cx={MIDDLE_X} cy={y} r={ORB_RADIUS} />
      </clipPath>
      <g className="day-card-rays-open" fill="var(--day-ray)">
        {isFull && <circle cx={MIDDLE_X} cy={y} r={ORB_RADIUS + 20} opacity=".13" />}
        <circle cx={MIDDLE_X} cy={y} r={ORB_RADIUS + 10} opacity=".2" />
      </g>
      <g clipPath={`url(#${discId})`}>
        <circle cx={MIDDLE_X} cy={y} r={ORB_RADIUS} fill="var(--day-light)" />
        {!isFull && <circle cx={MIDDLE_X + shadowX} cy={y} r={ORB_RADIUS + 1} fill="var(--day-moon-shadow)" />}
      </g>
    </>
  );
}

function SkyBeams({ y }: OrbProps) {
  return (
    <g className="day-card-rays-open" fill="var(--day-light)" opacity=".13">
      {turnsAround(SKY_BEAMS).map((turn) => (
        <path
          key={turn}
          transform={`rotate(${turn + 15} ${MIDDLE_X} ${y})`}
          d={`M${MIDDLE_X} ${y} L${MIDDLE_X - 15} -130 H${MIDDLE_X + 15}Z`}
        />
      ))}
    </g>
  );
}

/** A palm's leaves would cover most of the lowest star and leave a white speck. */
function Stars({ behindPalms }: Readonly<{ behindPalms: boolean }>) {
  return (behindPalms ? STARS.slice(0, -1) : STARS).map(({ x, y, scale }) => (
    <path
      key={`${x} ${y}`}
      transform={`translate(${x} ${y}) scale(${scale})`}
      fill="var(--day-star)"
      d={STAR_OUTLINE}
    />
  ));
}
