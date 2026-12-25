import { useId, type ReactNode } from 'react';

/** Shared drawing parts of the Joker, the Queen, the King and Scout, on a 200 by 200 canvas. Their colors are CSS variables. */
const CHARACTER_OUTLINE = 7;
const INNER_LINE = 4.4;
const LARGER_THAN_THE_CANVAS = 'M-200-200H400V400H-200Z';

type LineProps = Readonly<{ d: string; width?: number; color?: string }>;

export function CharacterLine({ d, width = INNER_LINE, color = 'var(--character-ink)' }: LineProps) {
  return <path d={d} fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" />;
}

type ShapeProps = Readonly<{
  d: string;
  fill: string;
  outline?: number;
  shade?: number;
  light?: number;
  /** How far the shade and the light reach in from the edge. */
  reach?: number;
  mirrored?: boolean;
  children?: ReactNode;
}>;

/** A filled shape with a soft shade on the lower right and a soft light on the upper left. Children sit under both. */
export function CharacterShape({
  d,
  fill,
  outline = CHARACTER_OUTLINE,
  shade = 0.17,
  light = 0.26,
  reach = 6,
  mirrored = false,
  children,
}: ShapeProps) {
  const inside = useId();
  const side = mirrored ? -1 : 1;
  const everythingOutside = `${LARGER_THAN_THE_CANVAS}${d}`;
  return (
    <>
      <path d={d} fill={fill} />
      <clipPath id={inside}>
        <path d={d} />
      </clipPath>
      <g clipPath={`url(#${inside})`}>
        {children}
        {shade > 0 && (
          <path
            d={everythingOutside}
            fillRule="evenodd"
            fill="var(--character-ink)"
            opacity={shade}
            transform={`translate(${-reach * side} ${-reach})`}
          />
        )}
        {light > 0 && (
          <path
            d={everythingOutside}
            fillRule="evenodd"
            fill="var(--character-light)"
            opacity={light}
            transform={`translate(${reach * 0.8 * side} ${reach * 0.8})`}
          />
        )}
      </g>
      {outline > 0 && <CharacterLine d={d} width={outline} />}
    </>
  );
}

export function Mirrored({ children }: Readonly<{ children: ReactNode }>) {
  return <g transform="translate(200 0) scale(-1 1)">{children}</g>;
}

type EyeProps = Readonly<{ x: number; y: number; size?: number }>;

export function OpenEye({ x, y, size = 1.06 }: EyeProps) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <ellipse rx="9.6" ry="12" fill="var(--character-ink)" />
      <path d="M-6.5 4.5C-4 10.5 4 10.5 6.5 4.5C5 9.8 2.5 11 0 11S-5 9.8-6.5 4.5Z" fill="var(--character-eye-glow)" />
      <circle cx="-2.7" cy="-4.6" r="4" fill="var(--character-light)" />
      <circle cx="3.6" cy="3.6" r="1.8" fill="var(--character-light)" />
    </g>
  );
}

/** `curve` is up for a smiling eye and down for a resting one. */
export function ClosedEye({ x, y, size = 1.06, curve }: EyeProps & Readonly<{ curve: 'up' | 'down' }>) {
  return (
    <path
      transform={`translate(${x} ${y}) scale(${size} ${curve === 'up' ? size : -size})`}
      d="M-13 5C-9.5-7.5 9.5-7.5 13 5C7-1.8-7-1.8-13 5Z"
      fill="var(--character-ink)"
      stroke="var(--character-ink)"
      strokeWidth="2.6"
      strokeLinejoin="round"
    />
  );
}

export function Blush({ x, y, color = 'var(--character-blush)' }: Readonly<{ x: number; y: number; color?: string }>) {
  return <ellipse cx={x} cy={y} rx="9.5" ry="6" fill={color} opacity=".5" />;
}
