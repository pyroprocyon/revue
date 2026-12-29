import { useId, type ReactNode } from 'react';
import { BEAMS_ABOVE_WORDS, FACE_ABOVE_WORDS } from './foilShapes';
import { WHOLE_CARD } from './RoyalFoil';

/** Shared drawing parts of the Moon Queen and the Sun King. Their colors are in moon-and-sun.css. */
export const AROUND_THE_FACE = {
  gradientUnits: 'userSpaceOnUse',
  cx: FACE_ABOVE_WORDS.x,
  cy: FACE_ABOVE_WORDS.y,
} as const;
export const IN_THE_MIDDLE = { cx: FACE_ABOVE_WORDS.x, cy: FACE_ABOVE_WORDS.y } as const;

type StopsProps = Readonly<{ colors: string; at: readonly number[]; opacity?: readonly number[] }>;

/** The first stop has the color `--<colors>-1`. */
export function Stops({ colors, at, opacity }: StopsProps) {
  return at.map((offset, index) => (
    <stop key={offset} offset={offset} stopColor={`var(--${colors}-${index + 1})`} stopOpacity={opacity?.[index]} />
  ));
}

type PaintProps = Readonly<{
  id: string;
  colors: string;
  steps: number;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}>;

/** A gradient on the 200 by 200 canvas of the characters. */
export function CharacterPaint({ id, colors, steps, ...line }: PaintProps) {
  const at = Array.from({ length: steps }, (_, index) => index / (steps - 1));
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" {...line}>
      <Stops colors={colors} at={at} />
    </linearGradient>
  );
}

const BEAM_STRENGTH = 1.12;
const BEAM_REACH = 270;

type SkyProps = Readonly<{ look: 'moon' | 'sun'; at: readonly number[]; faintest: number }>;

/** The colors behind the face, with beams that fade toward the edges. */
export function Sky({ look, at, faintest }: SkyProps) {
  const id = useId();
  return (
    <>
      <defs>
        <radialGradient id={`${id}sky`} {...AROUND_THE_FACE} r={BEAM_REACH}>
          <Stops colors={`${look}-sky`} at={at} />
        </radialGradient>
        <radialGradient id={`${id}reach`} {...AROUND_THE_FACE} r={BEAM_REACH}>
          <stop offset=".3" stopColor="var(--foil-light)" />
          <stop offset="1" stopColor="var(--foil-light)" stopOpacity={faintest} />
        </radialGradient>
        <mask id={`${id}fade`}>
          <rect {...WHOLE_CARD} fill={`url(#${id}reach)`} />
        </mask>
      </defs>
      <rect {...WHOLE_CARD} fill={`url(#${id}sky)`} />
      <g mask={`url(#${id}fade)`}>
        {BEAMS_ABOVE_WORDS.map((beam) => (
          <path
            key={beam.d}
            d={beam.d}
            fill={`var(--${look}-beam-${beam.color + 1})`}
            fillOpacity={beam.opacity * BEAM_STRENGTH}
          />
        ))}
      </g>
    </>
  );
}

type TwinkleProps = Readonly<{ x: number; y: number; size: number }>;

export function Twinkle({ x, y, size }: TwinkleProps) {
  const reach = size * 2.4;
  const middle = `${x} ${y}`;
  return (
    <path
      d={`M${x} ${y - reach}Q${middle} ${x + reach} ${y}Q${middle} ${x} ${y + reach}Q${middle} ${x - reach} ${y}Q${middle} ${x} ${y - reach}Z`}
      fill="var(--foil-light)"
    />
  );
}

type CrownStoneProps = Readonly<{ look: 'moon' | 'sun'; children: ReactNode }>;

/** The round stone in a gold ring on the crown. */
export function CrownStone({ look, children }: CrownStoneProps) {
  const id = useId();
  return (
    <>
      <defs>
        <radialGradient id={`${id}stone`} cx=".36" cy=".26" r=".85">
          <Stops colors={`${look}-stone`} at={[0, 0.5, 1]} />
        </radialGradient>
        <linearGradient id={`${id}ring`} x2="1" y2="1">
          <Stops colors="stone-ring" at={[0, 0.4, 1]} />
        </linearGradient>
      </defs>
      <circle r="24" fill="var(--character-ink)" />
      <circle r="20.5" fill={`url(#${id}ring)`} />
      <circle r="17" fill="var(--character-ink)" />
      <circle r="15.6" fill={`url(#${id}stone)`} />
      {children}
      <path
        d="M-12.3-5.2A13.3 13.3 0 0 1-6-11.9"
        fill="none"
        stroke="var(--character-light)"
        strokeWidth="2.2"
        strokeLinecap="round"
        opacity=".85"
      />
    </>
  );
}
