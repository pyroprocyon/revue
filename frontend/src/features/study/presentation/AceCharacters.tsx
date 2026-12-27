import { useId } from 'react';
import { CharacterLine, CharacterShape, Blush, Mirrored } from './characterArt';

const SILHOUETTE_LINE = 12.5;
const HEAD =
  'M100 60C127 60 148 67 161 84C172 98 177.5 113 177 127C177 132 178.5 136 182 140C176 143.5 169 144 163 142.5C149 160 126 168 100 168C74 168 51 160 37 142.5C31 144 24 143.5 18 140C21.5 136 23 132 23 127C22.5 113 28 98 39 84C52 67 73 60 100 60Z';
const EAR = 'M31 104C23 74 24 44 32 24C34.5 17.5 41.5 16.5 47 20.5C64 32 79 47 90 64L62 96Z';
const EAR_INSIDE = 'M39.5 82C35 62 36 45 40.5 33C52 42 63 53 71.5 66C58 67 47 73 39.5 82Z';
/** The head is ginger on the left and slate on the right. This covers the middle and the cheeks. */
const WHITE_FUR =
  'M96 40C98 66 92 92 78 104C60 116 42 122 0 124V210H200V124C158 122 140 116 122 104C108 92 102 66 104 40Z';
const STRIPES = 'M58 58L68 56L74 76Q72 81 68 78ZM76 57L86 56L87 74Q84.5 79 81.5 75Z';
const EYE_DIAMOND = 'M133 100L141 121L133 146L125 121Z';
const NOSE =
  'M100 129C104.5 129 107 130.3 107 132.6C107 135.4 103 138 100 138S93 135.4 93 132.6C93 130.3 95.5 129 100 129Z';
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

/** Jinx, a calico kitten in a jester's collar. The colors are in ace-finishes.css. */
export function JokerFace() {
  const twoColors = useId();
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
      <CharacterLine d={EAR} width={SILHOUETTE_LINE} />
      <Mirrored>
        <CharacterLine d={EAR} width={SILHOUETTE_LINE} />
      </Mirrored>
      <CharacterLine d={HEAD} width={SILHOUETTE_LINE} />
      <CharacterShape d={EAR} fill="var(--joker-ginger)" outline={0} shade={0} light={0.2} />
      <path d={EAR_INSIDE} fill="var(--joker-ear)" />
      <Mirrored>
        <CharacterShape d={EAR} fill="var(--joker-slate)" outline={0} shade={0.12} light={0} />
        <path d={EAR_INSIDE} fill="var(--joker-ear)" />
      </Mirrored>
      <linearGradient id={twoColors}>
        <stop offset=".5" stopColor="var(--joker-ginger)" />
        <stop offset=".5" stopColor="var(--joker-slate)" />
      </linearGradient>
      <CharacterShape d={HEAD} fill={`url(#${twoColors})`} outline={0} shade={0.12} light={0} reach={7}>
        <path d={WHITE_FUR} fill="var(--ace-character-cream)" />
        <path d={STRIPES} fill="var(--joker-stripe)" />
      </CharacterShape>
      <SlyFace />
    </svg>
  );
}

/** Heavy eyelids, one raised brow, a crooked smile and one small tooth. */
function SlyFace() {
  return (
    <>
      <path d={EYE_DIAMOND} fill="var(--ace-character-lilac)" />
      <Blush x={47} y={134} />
      <Blush x={153} y={134} />
      <SlyEye x={67} y={118} lid={-3.6} />
      <SlyEye x={133} y={117} lid={-6.6} />
      <CharacterLine d="M53.5 114.6C62 111.8 72 112 81 115.2M119 111.6C127 107.6 139 107.6 147 111.4" width={5} />
      <CharacterLine d="M56 104C62.5 101.5 70 101.8 76 104.5M121 97C128 90.5 139 90 146.5 95.5" width={4.6} />
      <path d={NOSE} fill="var(--character-ink)" />
      <CharacterLine d="M100 138V141.5M100 141.5C98 147.8 87.5 148.3 84.5 141.5M100 141.5C103.5 149.3 118.5 147.5 121.5 136.5" />
      <path d="M105.5 146.4L115 144.6L111.6 155Z" fill="var(--character-light)" />
      <CharacterLine d="M105.5 146.8L111.6 155L115.2 144.8" width={2.6} />
      <CharacterLine d="M103.5 145.8C108 147.6 114 146.2 118 142" />
    </>
  );
}

function SlyEye({ x, y, lid }: Readonly<{ x: number; y: number; lid: number }>) {
  const underTheLid = useId();
  return (
    <g transform={`translate(${x} ${y})`}>
      <clipPath id={underTheLid}>
        <path d={`M-16 ${lid}H16V18H-16Z`} />
      </clipPath>
      <g clipPath={`url(#${underTheLid})`}>
        <ellipse rx="10.6" ry="12.6" fill="var(--character-ink)" />
        <path
          d="M-7 4.8C-4.4 11 4.4 11 7 4.8C5.4 10.4 2.7 11.6 0 11.6S-5.4 10.4-7 4.8Z"
          fill="var(--character-eye-glow)"
        />
        <circle cx="-3" cy={lid + 4.8} r="3.7" fill="var(--character-light)" />
        <circle cx="4" cy="4" r="1.7" fill="var(--character-light)" />
      </g>
    </g>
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
