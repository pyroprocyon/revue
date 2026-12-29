import { useId } from 'react';
import { CharacterLine, CharacterShape, Mirrored } from './characterArt';
import {
  circle,
  FINE_LINE,
  InkShape,
  Jewel,
  Pearl,
  PEARL_SILHOUETTE_LINE,
  RAINBOW_EXTRA_WIDTH,
  SILHOUETTE_LINE,
  type RoyalFaceProps,
  type SilhouetteProps,
} from './royalArt';

const EAR = 'M56 104C45 98 34.5 105 36.5 116.5C38 127 46 134.5 57 132Z';
const FACE =
  'M52 78C49 104 49.5 125 57 138.5C64.5 152 80 164.5 100 164.5C120 164.5 135.5 152 143 138.5C150.5 125 151 104 148 78Z';
const FACE_SHADOW = 'M40 60H160V92C140 88 124 95 100 95C76 95 60 88 40 92Z';
const BROW = 'M62.5 97C71 93.5 83 96.5 93.5 105.5L91.5 110C82 104.5 72 102 63.5 103Z';
const HAIR =
  'M100 89.5C92 83.5 76 82.5 65 92C60.5 96.5 60 106 55.5 119C51 114 48 109 45.5 104C39 101 36 94 35.5 86C35 72 38 60 46 50H154C162 60 165 72 164.5 86C164 94 161 101 154.5 104C152 109 149 114 144.5 119C140 106 139.5 96.5 135 92C124 82.5 108 83.5 100 89.5Z';
const HAIR_STRANDS =
  'M57 111C48.5 103 45 92 46.5 78C49 89 53.5 96 61 100.5ZM65.5 93C59 87.5 56 80.5 56.5 71C60 79 64.5 83.5 71.5 86.5ZM80 84.5C76 80.5 74 76 74.5 69C77.5 75.5 82 79.5 88 82.5Z';
const HAIR_LIGHT = 'M40.5 92C37.5 80 40 68 46.5 58C44 69 43.5 80 44.5 92C43.5 95 41.5 95 40.5 92Z';
const CROWN_SHADOW = 'M40 50H160V86C128 72.5 72 72.5 40 86Z';
const CROWN =
  'M45 94L31 27C29.5 21.5 34 18.5 38 22L64 47L94 3C97-1.5 103-1.5 106 3L136 47L162 22C166 18.5 170.5 21.5 169 27L155 94C124 81 76 81 45 94Z';
const CROWN_BAND =
  'M43.5 77.5C76 64.5 124 64.5 156.5 77.5Q160.6 79.2 159.9 83.3L158.3 92Q157.4 96.2 153.5 94.7C124 82.5 76 82.5 46.5 94.7Q42.6 96.2 41.7 92L40.1 83.3Q39.4 79.2 43.5 77.5Z';
const CROWN_PEARLS = [
  { x: 31, y: 22, radius: 8 },
  { x: 100, y: -2, radius: 8 },
  { x: 169, y: 22, radius: 8 },
] as const;
const CROWN_SCALE = 0.96;
const CROWN_PLACE = `translate(100 75.5) scale(${CROWN_SCALE}) translate(-100 -92)`;
const DIAMOND = {
  whole: 'var(--king-diamond)',
  topLeft: 'var(--character-light)',
  topRight: 'var(--king-diamond-light)',
  lowerRight: 'var(--king-diamond-deep)',
  table: 'var(--king-diamond-light)',
  tableRight: 'var(--king-diamond-violet)',
  glint: 'var(--character-light)',
};

/** Like the Queen's, his crown rises above the 200 by 200 canvas. His colors are in ace-finishes.css. */
export function KingFace({ rainbowId, stone }: RoyalFaceProps) {
  return (
    <svg viewBox="0 -38 200 200" aria-hidden="true" className="ace-character">
      {rainbowId && (
        <g className="royal-outline">
          <Silhouette wider={RAINBOW_EXTRA_WIDTH} color={`url(#${rainbowId})`} />
        </g>
      )}
      <Silhouette />
      <Ear shade={0.08} />
      <Mirrored>
        <Ear shade={0.2} mirrored />
      </Mirrored>
      <CharacterShape d={FACE} fill="var(--ace-character-skin)" outline={FINE_LINE} reach={5} shade={0.13} light={0}>
        <path d={FACE_SHADOW} fill="var(--ace-character-skin-shade)" opacity=".34" />
      </CharacterShape>
      <g transform="translate(0 4.5)">
        <Eye x={79} />
        <Eye x={121} />
        <InkShape d={BROW} outline={3} />
        <Mirrored>
          <InkShape d={BROW} outline={3} />
        </Mirrored>
      </g>
      <CharacterLine d="M98 135.5C99 137 101.5 137 103 136" width={3.2} />
      <CharacterLine d="M88 148C95 152.5 106 152 113 146" width={4.6} />
      <CharacterShape d={HAIR} fill="var(--king-hair)" outline={FINE_LINE} reach={5} light={0}>
        <path d={HAIR_STRANDS} fill="var(--king-hair-shade)" />
        <Mirrored>
          <path d={HAIR_STRANDS} fill="var(--king-hair-shade)" />
        </Mirrored>
        <path d={CROWN_SHADOW} fill="var(--king-hair-shadow)" opacity=".3" />
      </CharacterShape>
      <path d={HAIR_LIGHT} fill="var(--king-hair-light)" />
      <Crown stone={stone} />
    </svg>
  );
}

/** The bold line around him. It sits behind everything, so the lines inside can stay fine. */
function Silhouette({ wider = 0, color }: SilhouetteProps) {
  const line = { width: SILHOUETTE_LINE + wider, color };
  const crownLine = { width: SILHOUETTE_LINE + wider / CROWN_SCALE, color };
  return (
    <>
      <CharacterLine d={EAR} {...line} />
      <Mirrored>
        <CharacterLine d={EAR} {...line} />
      </Mirrored>
      <CharacterLine d={FACE} {...line} />
      <CharacterLine d={HAIR} {...line} />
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

function Ear({ shade, mirrored = false }: Readonly<{ shade: number; mirrored?: boolean }>) {
  return (
    <>
      <CharacterShape
        d={EAR}
        fill="var(--ace-character-skin)"
        outline={FINE_LINE}
        reach={4}
        shade={shade}
        light={0}
        mirrored={mirrored}
      />
      <CharacterLine d="M44 114.5C46.5 114 48 116.5 47 120" width={2.9} />
    </>
  );
}

function Eye({ x }: Readonly<{ x: number }>) {
  const underTheLid = useId();
  return (
    <g transform={`translate(${x} 116)`}>
      <clipPath id={underTheLid}>
        <path d="M-14-6.6H14V16H-14Z" />
      </clipPath>
      <g clipPath={`url(#${underTheLid})`}>
        <ellipse rx="8.6" ry="10.4" fill="var(--character-ink)" />
        <path d="M-5.5 4C-3.5 9 3.5 9 5.5 4C4.2 8.4 2 9.6 0 9.6S-4.2 8.4-5.5 4Z" fill="var(--character-eye-glow)" />
        <circle cx="-2" cy="-2.6" r="3.2" fill="var(--character-light)" />
      </g>
      <CharacterLine d="M-11.5-6.8H11.5" width={5} />
    </g>
  );
}

function Crown({ stone }: Pick<RoyalFaceProps, 'stone'>) {
  return (
    <g transform={CROWN_PLACE}>
      <CharacterShape d={CROWN} fill="var(--ace-character-gold)" outline={FINE_LINE} light={0.5} />
      <CharacterShape d={CROWN_BAND} fill="var(--crown-band)" outline={FINE_LINE} reach={3.6} shade={0.2} light={0} />
      <CharacterLine d="M49 82.5C57.5 79.2 67 76.8 77 75.5" width={2.5} color="var(--crown-shine)" />
      {CROWN_PEARLS.map((pearl) => (
        <Pearl key={pearl.x} {...pearl} color="var(--king-pearl)" />
      ))}
      {stone ? (
        <g transform="translate(100 65) scale(.98)">{stone}</g>
      ) : (
        <g transform="translate(100 66) scale(.95)">
          <Jewel facets={DIAMOND} outline={5.5} />
        </g>
      )}
    </g>
  );
}
