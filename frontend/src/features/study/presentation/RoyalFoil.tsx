import { useId, type CSSProperties, type ReactNode } from 'react';
import type { Royal } from './acePresentation';
import {
  BEAMS_ABOVE_WORDS,
  FACE_ABOVE_WORDS,
  FOIL,
  scatterDots,
  spreadBeams,
  starShape,
  type Spot,
} from './foilShapes';

const RAINBOW = ['cyan', 'indigo', 'violet', 'pink', 'orange', 'yellow', 'green', 'cyan'] as const;
const QUEEN_FOIL = [1, 2, 3, 4, 5, 6] as const;
const KING_BEAMS = [
  'amber',
  'ember',
  'red',
  'rose',
  'violet',
  'purple',
  'blue',
  'purple',
  'violet',
  'rose',
  'red',
  'ember',
];
const STREAKS = [
  { x: -40, width: 34, opacity: 0.31 },
  { x: 22, width: 10, opacity: 0.43 },
  { x: 70, width: 46, opacity: 0.16 },
  { x: 150, width: 18, opacity: 0.38 },
  { x: 186, width: 60, opacity: 0.17 },
  { x: 290, width: 26, opacity: 0.34 },
  { x: 340, width: 10, opacity: 0.43 },
] as const;
const GLINTS = [
  { x: 18, y: 96, length: 60, color: 'green' },
  { x: 236, y: 20, length: 78, color: 'yellow' },
  { x: 250, y: 300, length: 75, color: 'pink' },
  { x: 20, y: 318, length: 70, color: 'cyan' },
  { x: 150, y: 356, length: 57, color: 'orange' },
  { x: 120, y: 14, length: 52, color: 'indigo' },
] as const;
const QUEEN_DOTS = scatterDots(71, 110, 5);
const KING_DUST = scatterDots(401, 100, 3.4);
const FACE_IN_THE_MIDDLE = { x: FOIL.width / 2, y: 192 };
const BEAMS_IN_THE_MIDDLE = spreadBeams(57, FACE_IN_THE_MIDDLE);
const SPARKLES = {
  behind: [
    { x: 34, y: 40, radius: 27 },
    { x: 250, y: 118, radius: 13 },
    { x: 22, y: 150, radius: 12 },
    { x: 16, y: 262, radius: 12 },
  ],
  over: [
    { x: 238, y: 34, radius: 17 },
    { x: 40, y: 232, radius: 23 },
    { x: 240, y: 222, radius: 27 },
    { x: 214, y: 262, radius: 11 },
  ],
} as const;
const SPARKLE_ROOM = 1.2;

const foilColor = (name: string | number) => `var(--foil-${name})`;
export const WHOLE_CARD = { width: FOIL.width, height: FOIL.height };

type RoyalFoilProps = Readonly<{ who: Royal; rainbowId: string; hasWords: boolean }>;

/** `scene` takes the place of the foil. `foreground` stands over the light that moves. */
type SceneryProps = Readonly<{ scene?: ReactNode; foreground?: ReactNode }>;

const CANVAS = { viewBox: `0 0 ${FOIL.width} ${FOIL.height}`, preserveAspectRatio: 'xMidYMid slice' };

export function RoyalFoil({ who, rainbowId, hasWords, scene, foreground }: RoyalFoilProps & SceneryProps) {
  const foil = who === 'queen' ? <RainbowFoil /> : <NightFoil hasWords={hasWords} />;
  return (
    <span className="royal-foil">
      <svg aria-hidden="true" {...CANVAS}>
        <linearGradient id={rainbowId} gradientUnits="userSpaceOnUse" x2="58" y2="46" spreadMethod="repeat">
          {RAINBOW.map((name, index) => (
            <stop key={index} offset={index / (RAINBOW.length - 1)} stopColor={foilColor(name)} />
          ))}
        </linearGradient>
        {scene ?? foil}
      </svg>
      <span className="royal-foil-colors" />
      {foreground && (
        <svg aria-hidden="true" {...CANVAS}>
          {foreground}
        </svg>
      )}
    </span>
  );
}

function RainbowFoil() {
  const id = useId();
  return (
    <>
      <defs>
        <linearGradient id={`${id}base`} x2="1" y2="1">
          {QUEEN_FOIL.map((step, index) => (
            <stop key={step} offset={index / (QUEEN_FOIL.length - 1)} stopColor={foilColor(`base-${step}`)} />
          ))}
        </linearGradient>
        <pattern id={`${id}grid`} width="11" height="11" patternUnits="userSpaceOnUse" patternTransform="rotate(28)">
          <circle cx="5.5" cy="5.5" r="1.5" fill={foilColor('light')} fillOpacity=".5" />
        </pattern>
        {GLINTS.map((glint) => (
          <radialGradient key={glint.color} id={id + glint.color}>
            <stop stopColor={foilColor(glint.color)} stopOpacity=".62" />
            <stop offset="1" stopColor={foilColor(glint.color)} stopOpacity="0" />
          </radialGradient>
        ))}
        <radialGradient id={`${id}edges`} cy=".45" r=".72">
          <stop offset=".55" stopColor={foilColor('deep')} stopOpacity="0" />
          <stop offset="1" stopColor={foilColor('deep')} stopOpacity=".5" />
        </radialGradient>
        <radialGradient id={`${id}glow`} cy=".4" r=".42">
          <stop stopColor={foilColor('light')} stopOpacity=".7" />
          <stop offset="1" stopColor={foilColor('light')} stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect {...WHOLE_CARD} fill={`url(#${id}base)`} />
      <rect {...WHOLE_CARD} fill={`url(#${id}grid)`} />
      {STREAKS.map(({ x, width, opacity }) => (
        <g key={x}>
          <Streak x={x} width={width} fill={foilColor('light')} fillOpacity={opacity} />
          <Streak x={x + width + 3} width={width * 0.35} fill={foilColor('shade')} fillOpacity={0.13} />
        </g>
      ))}
      {GLINTS.map((glint) => (
        <ellipse
          key={glint.color}
          cx={glint.x}
          cy={glint.y}
          rx={glint.length}
          ry="15"
          transform={`rotate(-58 ${glint.x} ${glint.y})`}
          fill={`url(#${id}${glint.color})`}
        />
      ))}
      <rect {...WHOLE_CARD} fill={`url(#${id}edges)`} />
      <rect {...WHOLE_CARD} fill={`url(#${id}glow)`} />
      <Dots dots={QUEEN_DOTS} />
    </>
  );
}

function Streak({ x, width, ...paint }: Readonly<{ x: number; width: number; fill: string; fillOpacity: number }>) {
  return <path d={`M${x} ${FOIL.height}L${x + 150} 0h${width}L${x + width} ${FOIL.height}Z`} {...paint} />;
}

function NightFoil({ hasWords }: Readonly<{ hasWords: boolean }>) {
  const id = useId();
  const { x, y } = hasWords ? FACE_ABOVE_WORDS : FACE_IN_THE_MIDDLE;
  const aroundTheFace = { gradientUnits: 'userSpaceOnUse', cx: x, cy: y } as const;
  return (
    <>
      <defs>
        <radialGradient id={`${id}base`} {...aroundTheFace} r="270">
          <stop stopColor={foilColor('base-1')} />
          <stop offset=".5" stopColor={foilColor('base-2')} />
          <stop offset="1" stopColor={foilColor('base-3')} />
        </radialGradient>
        <radialGradient id={`${id}reach`} {...aroundTheFace} r="250">
          <stop offset=".25" stopColor={foilColor('light')} />
          <stop offset=".95" stopColor={foilColor('light')} stopOpacity=".3" />
        </radialGradient>
        <mask id={`${id}fade`}>
          <rect {...WHOLE_CARD} fill={`url(#${id}reach)`} />
        </mask>
        <radialGradient id={`${id}glow`}>
          <stop offset=".3" stopColor={foilColor('glow-1')} stopOpacity=".62" />
          <stop offset=".62" stopColor={foilColor('glow-2')} stopOpacity=".26" />
          <stop offset="1" stopColor={foilColor('rose')} stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}foot`} x2="0" y2="1">
          <stop offset=".6" stopColor={foilColor('foot')} stopOpacity="0" />
          <stop offset=".84" stopColor={foilColor('foot')} stopOpacity=".82" />
        </linearGradient>
      </defs>
      <rect {...WHOLE_CARD} fill={`url(#${id}base)`} />
      <g mask={`url(#${id}fade)`}>
        {(hasWords ? BEAMS_ABOVE_WORDS : BEAMS_IN_THE_MIDDLE).map((beam) => (
          <path key={beam.d} d={beam.d} fill={foilColor(KING_BEAMS[beam.color]!)} fillOpacity={beam.opacity} />
        ))}
      </g>
      <circle cx={x} cy={y} r="150" fill={`url(#${id}glow)`} />
      <Dots dots={KING_DUST} />
      {hasWords && <rect {...WHOLE_CARD} fill={`url(#${id}foot)`} />}
    </>
  );
}

export function Dots({ dots }: Readonly<{ dots: ReturnType<typeof scatterDots> }>) {
  return (
    <g fill={foilColor('dots')}>
      {dots.map(({ x, y, radius, opacity }) => (
        <circle key={x} cx={x} cy={y} r={radius} fillOpacity={opacity} />
      ))}
    </g>
  );
}

type RoyalSparklesProps = RoyalFoilProps & Readonly<{ place: keyof typeof SPARKLES }>;

export function RoyalSparkles({ who, rainbowId, hasWords, place }: RoyalSparklesProps) {
  return (
    <span className="royal-sparkles">
      {SPARKLES[place].map((spot) => (
        <Sparkle key={spot.x} spot={placed(spot, who, hasWords)} rainbowId={rainbowId} />
      ))}
    </span>
  );
}

function placed({ x, y, radius }: Spot, who: Royal, hasWords: boolean): Spot {
  const drop = y > 200 ? 74 : 6;
  return { x: who === 'king' ? FOIL.width - x : x, y: hasWords ? y : y + drop, radius };
}

function Sparkle({ spot, rainbowId }: Readonly<{ spot: Spot; rainbowId: string }>) {
  const halo = useId();
  const { x, y, radius } = spot;
  const room = radius * SPARKLE_ROOM;
  const star = starShape(spot);
  const position = {
    left: `${((x - room) / FOIL.width) * 100}%`,
    top: `${((y - room) / FOIL.height) * 100}%`,
    width: `${((2 * room) / FOIL.width) * 100}%`,
    '--across': x / FOIL.width,
  } as CSSProperties;
  return (
    <span className="royal-sparkle" style={position}>
      <svg aria-hidden="true" viewBox={`${x - room} ${y - room} ${2 * room} ${2 * room}`}>
        <radialGradient id={halo}>
          <stop stopColor={foilColor('light')} stopOpacity=".95" />
          <stop offset=".45" stopColor={foilColor('light')} stopOpacity=".38" />
          <stop offset="1" stopColor={foilColor('light')} stopOpacity="0" />
        </radialGradient>
        <circle cx={x} cy={y} r={radius * 0.95} fill={`url(#${halo})`} />
        <g fill="none" stroke={`url(#${rainbowId})`} strokeLinejoin="round">
          <path className="royal-sparkle-haze" d={star} />
          <path className="royal-sparkle-edge" d={star} />
        </g>
        <path d={star} fill={foilColor('light')} />
      </svg>
    </span>
  );
}
