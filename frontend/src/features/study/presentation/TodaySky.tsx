import './day-card-hours.css';
import './today-sky.css';
import { useId, type CSSProperties, type ReactNode } from 'react';
import { DayCardHorizon } from './DayCardHorizon';
import type { dayCardScene, Horizon } from './dayCardScene';
import { STAR_OUTLINE, turnsAround } from './dayCardShapes';
import type { pathGeometry } from './todayPathGeometry';

const HORIZON_WIDTH = 125;
const CARD_GROUND_Y = 140;
const CARD_TALLEST_LANDMARK_Y = 99;
const CARD_LANDMARKS_START_X = 88;
const LARGEST_HORIZON_SCALE = 3.4;
/**
 * A wide picture shows only the outer part of the card's horizon, which then slopes down into the hill. Each cut lies on
 * its horizon's outline, and the slope leaves it toward `bendY`, so the join shows no step.
 */
const LANDMARK_CUTS: Record<Exclude<Horizon, 'hills'>, { x: number; y: number; bendY: number }> = {
  sea: { x: 46, y: 128, bendY: 128 },
  mayon: { x: 46, y: 128.2, bendY: 126.4 },
  'chocolate-hills': { x: 37, y: 128, bendY: 130 },
  palms: { x: 46, y: 127.2, bendY: 125.2 },
  city: { x: 47, y: 130, bendY: 130 },
  mountains: { x: 47, y: 131, bendY: 131 },
};
const PHONE_HORIZON_SHARE = 0.75;
const SUN_POINTS = 16;
const SKY_BEAMS = 12;
const BEAM_LENGTH = 900;
const BEAM_HALF_WIDTH = 100;
const ORB_REACH = 2.1;
const DAY_GAP_PX = 4;
const STAR_SCALE = 1.5;
const STAR_GAP_PX = 8;
const STAR_CLEARANCE_IN_MOON_WIDTHS = 0.9;
const STARS = [
  { x: 0.06, y: 0.36, size: 1 },
  { x: 0.16, y: 0.5, size: 0.7 },
  { x: 0.27, y: 0.4, size: 0.8 },
  { x: 0.36, y: 0.52, size: 0.6 },
  { x: 0.42, y: 0.34, size: 0.7 },
  { x: 0.66, y: 0.36, size: 0.7 },
  { x: 0.78, y: 0.3, size: 0.6 },
];

type SkyProps = Readonly<{
  scene: ReturnType<typeof dayCardScene>;
  width: number;
  path: ReturnType<typeof pathGeometry>;
}>;

export function TodaySky({ scene: { hour, horizon }, width, path }: SkyProps) {
  const id = useId();
  const { height, hills, marker, wordsBottom, horizonY } = path;
  const flatUntil = height > 0 ? Math.min(0.62, (wordsBottom + 4) / height) : 0;
  const phoneScale = (width / HORIZON_WIDTH) * PHONE_HORIZON_SHARE;
  const scaleBelowDay = (horizonY - path.dayLabel.bottom - DAY_GAP_PX) / (CARD_GROUND_Y - CARD_TALLEST_LANDMARK_Y);
  const scale = Math.max(0, Math.min(phoneScale, LARGEST_HORIZON_SCALE, scaleBelowDay));
  const horizonEnd = HORIZON_WIDTH * scale;
  const cut = horizon === 'hills' ? null : LANDMARK_CUTS[horizon];
  const landmark = cut
    ? {
        end: (HORIZON_WIDTH - CARD_LANDMARKS_START_X) * scale,
        top: horizonY - (CARD_GROUND_Y - CARD_TALLEST_LANDMARK_Y) * scale,
      }
    : { end: marker.x, top: hills.behindTop };
  const isSun = hour.light === 'sun';
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      preserveAspectRatio="none"
      aria-hidden="true"
      className="today-path-drawing today-sky"
    >
      <defs>
        <linearGradient id={`${id}sky`} x2="0" y2="1">
          <stop stopColor="var(--today-sky-top)" />
          <stop offset={flatUntil} stopColor="var(--today-sky-top)" />
          <stop offset={flatUntil + 0.06} stopColor="color-mix(in srgb, var(--today-sky-top) 80%, var(--sky-middle))" />
          <stop offset={flatUntil + 0.14} stopColor="color-mix(in srgb, var(--today-sky-top) 30%, var(--sky-middle))" />
          <stop offset={Math.min(0.86, flatUntil + 0.24)} stopColor="var(--sky-middle)" />
          <stop offset={Math.min(0.98, flatUntil + 0.46)} stopColor="var(--sky-low)" />
        </linearGradient>
        <linearGradient id={`${id}hill`} x1="1" x2="0" y2="1">
          <stop stopColor="var(--today-hill-lit)" />
          <stop offset=".3" stopColor="var(--day-hill)" />
          <stop offset=".85" stopColor="var(--today-hill-shaded)" />
        </linearGradient>
        <linearGradient
          id={`${id}fade`}
          gradientUnits="userSpaceOnUse"
          x2="0"
          y1={wordsBottom}
          y2={wordsBottom + height * 0.3}
        >
          <stop stopColor="var(--oc-white)" stopOpacity=".12" />
          <stop offset="1" stopColor="var(--oc-white)" />
        </linearGradient>
        {cut && (
          <clipPath id={`${id}landmark`}>
            <rect x={cut.x} y="0" width={HORIZON_WIDTH - cut.x} height="175" />
          </clipPath>
        )}
        <mask id={`${id}words`} maskUnits="userSpaceOnUse" x="0" y="0" width={width} height={height}>
          <rect width={width} height={height} fill={`url(#${id}fade)`} />
        </mask>
      </defs>
      <rect width={width} height={height} fill={`url(#${id}sky)`} />
      {isSun ? (
        <g mask={`url(#${id}words)`}>
          <g className="today-sky-beams" fill="var(--day-light)" opacity=".16">
            {turnsAround(SKY_BEAMS).map((turn) => (
              <path
                key={turn}
                transform={`rotate(${turn + 15} ${marker.x} ${marker.y})`}
                d={`M${marker.x} ${marker.y}l${-BEAM_HALF_WIDTH} ${-BEAM_LENGTH}h${2 * BEAM_HALF_WIDTH}Z`}
              />
            ))}
          </g>
        </g>
      ) : (
        STARS.map(({ x, y, size }) => ({ x: x * width, y: y * height, size }))
          .filter(
            (star) =>
              star.y > wordsBottom + STAR_GAP_PX &&
              (star.x > landmark.end + STAR_GAP_PX || star.y < landmark.top - STAR_GAP_PX) &&
              Math.hypot(star.x - marker.x, star.y - marker.y) > path.markerSize * STAR_CLEARANCE_IN_MOON_WIDTHS,
          )
          .map(({ x, y, size }) => (
            <path
              key={`${x} ${y}`}
              transform={`translate(${x} ${y}) scale(${size * STAR_SCALE})`}
              fill="var(--day-star)"
              d={STAR_OUTLINE}
            />
          ))
      )}
      {cut ? (
        <g transform={`translate(${horizonEnd} ${horizonY - CARD_GROUND_Y * scale}) scale(${-scale} ${scale})`}>
          <g clipPath={`url(#${id}landmark)`}>
            <DayCardHorizon horizon={horizon} light={hour.light} />
          </g>
          <path d={`M${cut.x + 1} ${cut.y}Q20 ${cut.bendY} -10 142V175H${cut.x + 1}Z`} fill="var(--day-hill)" />
        </g>
      ) : (
        <path d={hills.behind} fill="var(--day-hill)" />
      )}
      <path d={hills.path} fill={`url(#${id}hill)`} />
      <path d={hills.front} fill="var(--day-ground)" />
    </svg>
  );
}

type LightProps = Readonly<{ light: 'sun' | 'moon'; path: SkyProps['path'] }>;

/** Lies under the path, so the days ahead keep their color. It stays below the exam's words, which keep their contrast. */
export function TodayGlow({ light, path }: LightProps) {
  const glowId = useId();
  const { marker, markerSize, wordsBottom } = path;
  const radius = markerSize / 2;
  const covered = wordsBottom - (marker.y - orbReach(radius));
  return (
    <OrbDrawing path={path} coveredByWords={covered > 0 ? covered : undefined}>
      {light === 'sun' ? (
        <>
          <radialGradient id={glowId}>
            <stop offset=".4" stopColor="var(--day-light)" stopOpacity=".7" />
            <stop offset="1" stopColor="var(--day-light)" stopOpacity="0" />
          </radialGradient>
          <circle r={radius * 2.05} fill={`url(#${glowId})`} />
        </>
      ) : (
        <g fill="var(--day-ray)">
          <circle r={radius * 1.6} opacity=".13" />
          <circle r={radius * 1.3} opacity=".2" />
        </g>
      )}
    </OrbDrawing>
  );
}

export function TodayRays({ path }: Readonly<{ path: SkyProps['path'] }>) {
  const radius = path.markerSize / 2;
  return (
    <OrbDrawing path={path} className="today-rays">
      <g fill="var(--day-ray)">
        {turnsAround(SUN_POINTS).map((turn, index) => {
          const tip = radius * (index % 2 === 0 ? path.rays : 1 + (path.rays - 1) * 0.55);
          return (
            <path
              key={turn}
              transform={`rotate(${turn})`}
              d={`M${-radius * 0.17} ${-radius * 0.97}L0 ${-tip}L${radius * 0.17} ${-radius * 0.97}Z`}
            />
          );
        })}
        <circle r={radius * 1.05} />
      </g>
    </OrbDrawing>
  );
}

const orbReach = (radius: number) => Math.ceil(radius * ORB_REACH);

/** The span carries the rise, because Chromium moves an SVG with `translate` on the busy main thread, away from the count. */
function OrbDrawing({
  path: { marker, markerSize },
  coveredByWords,
  className,
  children,
}: Readonly<{ path: SkyProps['path']; coveredByWords?: number; className?: string; children: ReactNode }>) {
  const reach = orbReach(markerSize / 2);
  const place = { left: marker.x - reach, top: marker.y - reach, width: 2 * reach, height: 2 * reach };
  return (
    <span
      className="today-orb"
      aria-hidden="true"
      data-under-words={coveredByWords !== undefined || undefined}
      style={{ ...place, '--covered': `${coveredByWords ?? 0}px` } as CSSProperties}
    >
      <svg viewBox={`${-reach} ${-reach} ${2 * reach} ${2 * reach}`} className={className}>
        {children}
      </svg>
    </span>
  );
}
