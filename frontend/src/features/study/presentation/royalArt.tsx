import { useId, type ReactNode } from 'react';
import { CharacterLine, CharacterShape } from './characterArt';

/** Shared drawing parts of the Queen and the King. A bold line runs around each of them, and the lines inside are fine. */
export const SILHOUETTE_LINE = 10.6;
export const PEARL_SILHOUETTE_LINE = 8.2;
export const FINE_LINE = 3.4;
export const RAINBOW_EXTRA_WIDTH = 9;
export const LIGHT_EXTRA_WIDTH = 14;

/** `stone` takes the place of the heart on the crown. */
export type RoyalFaceProps = Readonly<{ rainbowId?: string; stone?: ReactNode }>;
export type SilhouetteProps = Readonly<{ wider?: number; color?: string }>;

const JEWEL =
  'M0 13.5C-9 7-14 1.5-14-5C-14-10.5-10-13.5-6.5-13.5C-3.5-13.5-1.2-12 0-9.5C1.2-12 3.5-13.5 6.5-13.5C10-13.5 14-10.5 14-5C14 1.5 9 7 0 13.5Z';
const FACETS = {
  whole: 'M-16-16H16V16H-16Z',
  topLeft: 'M-16-16H0V-6.5L-7-6L-16-4Z',
  topRight: 'M0-16H16V-4L7-6L0-6.5Z',
  lowerRight: 'M16-6L7-6L6.5-1L0 6V16L16 4Z',
  table: 'M-7-6L0-6.5L7-6L6.5-1L0 6L-6.5-1Z',
  tableRight: 'M0-6.5L7-6L6.5-1L0 6Z',
  glint: 'M-7-6L0-6.5L-6.5-1Z',
} as const;

type JewelProps = Readonly<{
  /** The color of each facet, drawn in this order. */
  facets: Partial<Record<keyof typeof FACETS, string>>;
  outline: number;
}>;

/** The heart-shaped stone on a crown. */
export function Jewel({ facets, outline }: JewelProps) {
  const insideTheJewel = useId();
  return (
    <>
      <CharacterLine d={JEWEL} width={outline} />
      <clipPath id={insideTheJewel}>
        <path d={JEWEL} />
      </clipPath>
      <g clipPath={`url(#${insideTheJewel})`}>
        {Object.entries(facets).map(([facet, color]) => (
          <path key={facet} d={FACETS[facet as keyof typeof FACETS]} fill={color} />
        ))}
      </g>
    </>
  );
}

type Circle = Readonly<{ x: number; y: number; radius: number }>;

export function circle({ x, y, radius }: Circle) {
  return `M${x - radius} ${y}a${radius} ${radius} 0 1 0 ${2 * radius} 0a${radius} ${radius} 0 1 0${-2 * radius} 0Z`;
}

export function Pearl({ color, ...place }: Circle & Readonly<{ color: string }>) {
  return <CharacterShape d={circle(place)} fill={color} outline={FINE_LINE} reach={2.4} shade={0.14} light={0.7} />;
}

export function InkShape({ d, outline = 1.7 }: Readonly<{ d: string; outline?: number }>) {
  return (
    <path
      d={d}
      fill="var(--character-ink)"
      stroke="var(--character-ink)"
      strokeWidth={outline}
      strokeLinejoin="round"
    />
  );
}
