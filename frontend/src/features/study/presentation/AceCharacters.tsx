import { CharacterLine, CharacterShape } from './characterArt';
import jinx from './jinx/jinx.svg?inline';

const COLLAR = 'M42 138L20 176L52 172L68 198L100 180L132 198L148 172L180 176L158 138C142 166 58 166 42 138Z';
const COLLAR_COLORS = [
  { d: 'M58 140L68 200L100 180V140Z', fill: 'var(--ace-character-coral)' },
  { d: 'M100 140V180L132 198L148 172V140Z', fill: 'var(--ace-character-violet)' },
  { d: 'M146 140L148 172L182 178L160 130Z', fill: 'var(--ace-character-gold)' },
] as const;
const COLLAR_BELLS = [
  { x: 20, y: 178 },
  { x: 68, y: 198 },
  { x: 132, y: 198 },
  { x: 180, y: 178 },
] as const;

/** Jinx, a calico kitten in a jester's collar. The collar's colors are in ace-finishes.css. */
export function JokerFace() {
  return (
    <svg viewBox="-6 6 212 206" aria-hidden="true" className="ace-character">
      <CharacterLine d={COLLAR} width={12} />
      <CharacterShape d={COLLAR} fill="var(--ace-character-indigo)" outline={0} shade={0.14} light={0}>
        {COLLAR_COLORS.map(({ d, fill }) => (
          <path key={d} d={d} fill={fill} />
        ))}
      </CharacterShape>
      <CharacterLine d="M54 164L52 172M100 172V180M146 164L148 172" width={3.4} />
      {COLLAR_BELLS.map((bell) => (
        <Bell key={bell.x} {...bell} />
      ))}
      <image href={jinx} x="-6" y="6" width="212" height="206" />
    </svg>
  );
}

function Bell({ x, y }: Readonly<{ x: number; y: number }>) {
  return (
    <g transform={`translate(${x} ${y})`}>
      <CharacterShape
        d="M-7.5 0a7.5 7.5 0 1 0 15 0a7.5 7.5 0 1 0-15 0Z"
        fill="var(--ace-character-gold)"
        outline={4.6}
        reach={2.6}
        shade={0.2}
        light={0.55}
      />
      <CharacterLine d="M-3.75 1.5H3.75M0 1.9V4.65" width={2.2} />
    </g>
  );
}
