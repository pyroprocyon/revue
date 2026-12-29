import { useId } from 'react';
import { Blush, CharacterLine, CharacterShape, Mirrored } from './characterArt';
import {
  circle,
  FINE_LINE,
  InkShape,
  Jewel,
  LIGHT_EXTRA_WIDTH,
  Pearl,
  PEARL_SILHOUETTE_LINE,
  RAINBOW_EXTRA_WIDTH,
  SILHOUETTE_LINE,
  type RoyalFaceProps,
  type SilhouetteProps,
} from './royalArt';

const LONG_LOCK = 'M52 54C26 62 11 94 15 128C19 164 48 194 99 211C81 193 70 174 68 146L64 60Z';
const LONG_LOCK_STRANDS =
  'M51.3 64.1C13.6 119.9 36.7 178.9 94.2 208.3C44 182.1 31 112.9 51.3 64.1ZM59.6 117.2C47.6 157.9 66.7 184.6 97.1 209.4C67.6 183.3 70.9 151 59.6 117.2Z';
const EAR = 'M56 105C45 98.5 34.5 105 36.5 116.5C38 126.5 46 134 57 131.5Z';
const EARRING_PEARL = { x: 43, y: 145.5, radius: 6.2 } as const;
const FACE =
  'M54 80C51 104 51 122.5 58.5 135.5C66 148.5 81 162.5 100 162.5C119 162.5 134 148.5 141.5 135.5C149 122.5 149 104 146 80Z';
const FACE_SHADOW = 'M40 60H160V96C140 92 124 97 100 97C76 97 60 92 40 96Z';
const BROW = 'M62.5 105.5C69 98.5 79 97.5 91 102.5L90 105.5C79.5 102.2 71 102.7 64 107.5Z';
const FRONT_HAIR =
  'M100 91C92 84 77 83 66 91C59 97 57.5 105 54 115C47 108 41.5 98 41 84C41 72 43 62 49 52H151C157 62 159 72 159 84C158.5 98 153 108 146 115C142.5 105 141 97 134 91C123 83 108 84 100 91Z';
const CROWN_SHADOW = 'M46 87C64 94.5 82 87 100 87C118 87 136 94.5 154 87V60H46Z';
const CROWN =
  'M57 67.5L42.5 24C41.5 20.5 45 18.5 47.5 21L64 38L70 12.5C71 9 75 9 76.5 12L87 33L97 1C98-2 102-2 103 1L113 33L123.5 12C125 9 129 9 130 12.5L136 38L152.5 21C155 18.5 158.5 20.5 157.5 24L143 67.5C117 59.5 83 59.5 57 67.5Z';
const CROWN_BAND =
  'M54.5 55C83 46.5 117 46.5 145.5 55Q149 56.2 148.4 59.5L147 66.5Q146.2 69.8 143 68.8C117 61 83 61 57 68.8Q53.8 69.8 53 66.5L51.6 59.5Q51 56.2 54.5 55Z';
const CROWN_PEARLS = [
  { x: 43, y: 19, radius: 5.2 },
  { x: 72.5, y: 8, radius: 5.6 },
  { x: 100, y: -5, radius: 6.8 },
  { x: 127.5, y: 8, radius: 5.6 },
  { x: 157, y: 19, radius: 5.2 },
] as const;
const CROWN_SCALE = 1.2;
const CROWN_PLACE = `translate(100 84.5) scale(${CROWN_SCALE}) translate(-100 -66)`;
const RUBY = {
  whole: 'var(--queen-ruby)',
  topLeft: 'var(--queen-ruby-shine)',
  topRight: 'var(--queen-ruby-light)',
  lowerRight: 'var(--queen-ruby-deep)',
  table: 'var(--queen-ruby-light)',
  glint: 'var(--queen-ruby-shine)',
};

/** Her crown rises above the 200 by 200 canvas of the other characters. Her colors are in ace-finishes.css. */
export function QueenFace({ rainbowId, stone }: RoyalFaceProps) {
  return (
    <svg viewBox="0 -14 200 230" aria-hidden="true" className="ace-character">
      {rainbowId && (
        <g className="royal-outline">
          <Silhouette wider={LIGHT_EXTRA_WIDTH} color="var(--foil-light)" />
          <Silhouette wider={RAINBOW_EXTRA_WIDTH} color={`url(#${rainbowId})`} />
        </g>
      )}
      <Silhouette />
      <Mirrored>
        <LongLock mirrored />
      </Mirrored>
      <LongLock />
      <CharacterLine d="M32.9 78.9C26.3 92.9 24.1 108.8 25.2 124.2" width={5} color="var(--queen-hair-light)" />
      <CharacterLine d="M27.2 138.3L27.4 139.3" width={5} color="var(--queen-hair-light)" />
      <EarWithPearl />
      <Mirrored>
        <EarWithPearl />
      </Mirrored>
      <CharacterShape d={FACE} fill="var(--ace-character-skin)" outline={FINE_LINE} reach={5} shade={0.12} light={0}>
        <path d={FACE_SHADOW} fill="var(--ace-character-skin-shade)" opacity=".3" />
        <Blush x={66} y={136} color="var(--ace-character-coral)" />
        <Blush x={134} y={136} color="var(--ace-character-coral)" />
      </CharacterShape>
      <Eye />
      <Mirrored>
        <Eye />
      </Mirrored>
      <circle cx="77" cy="118.2" r="3.1" fill="var(--character-light)" />
      <circle cx="119" cy="118.2" r="3.1" fill="var(--character-light)" />
      <CharacterLine d="M98.2 136.5C99.2 137.7 101 137.7 102 136.7" width={2.8} />
      <CharacterLine d="M89.5 147C94 151.5 106 151.5 110.5 147" width={4.2} />
      <CharacterShape d={FRONT_HAIR} fill="var(--queen-hair)" outline={FINE_LINE} reach={5} light={0}>
        <path d={CROWN_SHADOW} fill="var(--queen-hair-shadow)" opacity=".34" />
      </CharacterShape>
      <Crown stone={stone} />
    </svg>
  );
}

/** The bold line around her. It sits behind everything, so the lines inside can stay fine. */
function Silhouette({ wider = 0, color }: SilhouetteProps) {
  const line = { width: SILHOUETTE_LINE + wider, color };
  const crownLine = { width: SILHOUETTE_LINE + wider / CROWN_SCALE, color };
  const lockAndEar = (
    <>
      <CharacterLine d={LONG_LOCK} {...line} />
      <CharacterLine d={EAR} {...line} />
      <CharacterLine d={circle(EARRING_PEARL)} width={PEARL_SILHOUETTE_LINE + wider} color={color} />
    </>
  );
  return (
    <>
      {lockAndEar}
      <Mirrored>{lockAndEar}</Mirrored>
      <CharacterLine d={FACE} {...line} />
      <CharacterLine d={FRONT_HAIR} {...line} />
      <g transform={CROWN_PLACE}>
        <CharacterLine d={CROWN} {...crownLine} />
        <CharacterLine d={CROWN_BAND} {...crownLine} />
        {CROWN_PEARLS.map((pearl) => (
          <CharacterLine
            key={pearl.x}
            d={circle(pearl)}
            width={PEARL_SILHOUETTE_LINE + wider / CROWN_SCALE}
            color={color}
          />
        ))}
      </g>
    </>
  );
}

function LongLock({ mirrored = false }: Readonly<{ mirrored?: boolean }>) {
  return (
    <CharacterShape
      d={LONG_LOCK}
      fill="var(--queen-hair)"
      outline={FINE_LINE}
      reach={5}
      shade={0.15}
      light={0}
      mirrored={mirrored}
    >
      <path d={LONG_LOCK_STRANDS} fill="var(--queen-hair-shade)" opacity=".75" />
    </CharacterShape>
  );
}

function EarWithPearl() {
  return (
    <>
      <CharacterShape d={EAR} fill="var(--ace-character-skin)" outline={FINE_LINE} reach={4} shade={0.1} light={0} />
      <CharacterLine d="M42.5 113.5C45 113.2 46.3 115.5 45.3 118.5" width={2.7} />
      <CharacterLine d="M43 132V139" width={6} />
      <CharacterLine d="M43 131V140" width={2.4} color="var(--ace-character-gold)" />
      <Pearl {...EARRING_PEARL} color="var(--queen-pearl)" />
    </>
  );
}

function Eye() {
  const underTheLid = useId();
  return (
    <>
      <g transform="translate(79 121)">
        <clipPath id={underTheLid}>
          <path d="M-14-4C-9-9.5 5-10 12-5V16H-14Z" />
        </clipPath>
        <g clipPath={`url(#${underTheLid})`}>
          <ellipse rx="8.4" ry="10.4" fill="var(--character-ink)" />
          <path
            d="M-5.6 3.6C-3.5 9 3.5 9 5.6 3.6C4.3 8.6 2 9.7 0 9.7S-4.3 8.6-5.6 3.6Z"
            fill="var(--ace-character-coral)"
          />
        </g>
        <CharacterLine d="M11-4.6C5-9.2-6-9.4-11.5-4.2" width={4.6} />
        <InkShape d="M-9-6.5C-12-6-15-7-17.5-10C-17.5-5-14-1.5-10.5-1.8Z" />
      </g>
      <InkShape d={BROW} />
    </>
  );
}

function Crown({ stone }: Pick<RoyalFaceProps, 'stone'>) {
  return (
    <g transform={CROWN_PLACE}>
      <CharacterShape d={CROWN} fill="var(--ace-character-gold)" outline={FINE_LINE} reach={4.6} light={0.5} />
      <CharacterShape d={CROWN_BAND} fill="var(--crown-band)" outline={FINE_LINE} reach={3} shade={0.2} light={0} />
      <CharacterLine d="M58.5 59.2C66 57 74 55.5 82 54.7" width={2} color="var(--crown-shine)" />
      {CROWN_PEARLS.map((pearl) => (
        <Pearl key={pearl.x} {...pearl} color="var(--queen-pearl)" />
      ))}
      {stone ? (
        <g transform="translate(100 49.5) scale(.74)">{stone}</g>
      ) : (
        <g transform="translate(100 48.5) scale(.73)">
          <Jewel facets={RUBY} outline={6.6} />
        </g>
      )}
    </g>
  );
}
