import { useId } from 'react';
import type { AceFinish } from '../application/aces';
import { facets, gemColor, STONE, TABLE_POINTS } from './gemStone';

type Cut = 'smooth' | 'faceted' | 'rimmed';

const cuts: Record<AceFinish, Cut> = {
  'deep-indigo': 'smooth',
  'bright-indigo': 'smooth',
  emerald: 'faceted',
  ruby: 'faceted',
  diamond: 'faceted',
  'onyx-violet': 'rimmed',
  'onyx-cyan': 'rimmed',
  'onyx-pink': 'rimmed',
  spectrum: 'rimmed',
};

const BACK = { centerX: 20.4749, degrees: 45, dimming: 0.13, rimOpacity: 0.72, sheenOpacity: 0.24, inFront: false };
const FRONT = { centerX: 15.5251, degrees: -45, dimming: 0, rimOpacity: 1, sheenOpacity: 0.36, inFront: true };
type Place = typeof BACK;

const rimColors = [
  [0, 'var(--ace-rim-1)'],
  [0.4, 'var(--ace-rim-2)'],
  [0.7, 'var(--ace-rim-3)'],
  [1, 'var(--ace-rim-4)'],
] as const;
const spectrumColors = [
  [0, 'var(--ace-spectrum-cyan)'],
  [0.3, 'var(--ace-spectrum-violet)'],
  [0.52, 'var(--ace-spectrum-pink)'],
  [0.74, 'var(--ace-spectrum-amber)'],
  [1, 'var(--ace-spectrum-green)'],
] as const;

const BEZEL_WIDTH = 0.55;
const RIM_WIDTH = 0.5;
const SPECTRUM_RIM_WIDTH = 0.75;
const FACET_LIT_BY_THE_RIM = 0.6;

export function GemHeart({ finish }: Readonly<{ finish: AceFinish }>) {
  return (
    <svg aria-hidden="true" viewBox="3.4 5.8 29.2 24.2" className="ace-gem">
      <Stone finish={finish} place={BACK} />
      <Stone finish={finish} place={FRONT} />
    </svg>
  );
}

function Stone({ finish, place }: Readonly<{ finish: AceFinish; place: Place }>) {
  const id = useId();
  const cut = cuts[finish];
  const { centerX, degrees, rimOpacity, sheenOpacity } = place;
  const everyColor = finish === 'spectrum';
  const rimWidth = everyColor ? SPECTRUM_RIM_WIDTH : RIM_WIDTH;
  return (
    <g transform={`translate(${centerX} 17.9185) rotate(${degrees})`}>
      <StoneShape grownBy={BEZEL_WIDTH} fill="var(--gem-bezel)" />
      {cut === 'rimmed' && (
        <>
          <RimGradient id={`${id}-rim`} colors={everyColor ? spectrumColors : rimColors} place={place} />
          <StoneShape grownBy={0} fill={`url(#${id}-rim)`} opacity={rimOpacity} />
        </>
      )}
      {cut === 'smooth' ? (
        <SmoothStone id={id} place={place} />
      ) : (
        <>
          <clipPath id={`${id}-edge`}>
            <StoneShape grownBy={cut === 'rimmed' ? -rimWidth : 0} />
          </clipPath>
          <g clipPath={`url(#${id}-edge)`}>
            <CutStone id={id} rimmed={cut === 'rimmed'} place={place} />
            {everyColor && <polygon points={TABLE_POINTS} fill={`url(#${id}-rim)`} opacity={sheenOpacity} />}
          </g>
        </>
      )}
    </g>
  );
}

function StoneShape({ grownBy, ...paint }: Readonly<{ grownBy: number; fill?: string; opacity?: number }>) {
  const width = STONE.width + 2 * grownBy;
  const height = STONE.height + 2 * grownBy;
  return <rect x={-width / 2} y={-height / 2} width={width} height={height} rx={STONE.corner + grownBy} {...paint} />;
}

type StoneProps = Readonly<{ id: string; place: Place }>;

function SmoothStone({ id, place: { dimming, inFront } }: StoneProps) {
  return (
    <>
      <radialGradient id={`${id}-stone`} cx={inFront ? 0.62 : 0.2} cy={inFront ? 0.12 : 0.4} r=".95">
        <stop stopColor={gemColor(0.86 - dimming)} />
        <stop offset=".3" stopColor={gemColor(0.6 - dimming)} />
        <stop offset=".75" stopColor={gemColor(0.3 - dimming)} />
        <stop offset="1" stopColor={gemColor(0.14)} />
      </radialGradient>
      <StoneShape grownBy={0} fill={`url(#${id}-stone)`} />
    </>
  );
}

function CutStone({ id, rimmed, place: { degrees, dimming, inFront } }: StoneProps & Readonly<{ rimmed: boolean }>) {
  const lit = (color: string, rim: string, share: number) =>
    rimmed ? `color-mix(in srgb, var(${rim}) ${share}%, ${color})` : color;
  const left = inFront ? 4 : -4;
  return (
    <>
      {facets(degrees).map(({ points, light }) => {
        const color = gemColor(0.44 + light * 0.44 - dimming);
        const fill = light > FACET_LIT_BY_THE_RIM ? lit(color, '--ace-gem-light', 45) : color;
        return <polygon key={points} points={points} fill={fill} />;
      })}
      <linearGradient id={`${id}-table`} gradientUnits="userSpaceOnUse" x1={left} y1="-7" x2={-left} y2="8">
        <stop stopColor={lit(gemColor(0.8 - dimming), '--ace-gem-shine', 30)} />
        <stop offset=".5" stopColor={gemColor(0.5 - dimming)} />
        <stop offset="1" stopColor={gemColor(0.26 - dimming)} />
      </linearGradient>
      <polygon points={TABLE_POINTS} fill={`url(#${id}-table)`} />
    </>
  );
}

function RimGradient({
  id,
  colors,
  place: { inFront },
}: StoneProps & Readonly<{ colors: readonly (readonly [offset: number, color: string])[] }>) {
  const left = inFront ? 6 : -9;
  return (
    <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={left} y1="-11" x2={-left} y2="11">
      {colors.map(([offset, color]) => (
        <stop key={offset} offset={offset} stopColor={color} />
      ))}
    </linearGradient>
  );
}
