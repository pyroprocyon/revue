import { useId } from 'react';
import { HEART_BACK_CARD, HEART_FRONT_CARD } from '../../../../shared/ui/heartShape';
import { Blush, CharacterLine, CharacterShape, ClosedEye, OpenEye } from '../characterArt';

const HEAD =
  'M100 44C122 44 139 49 149 60C162 74 169 89 172 105C174 112 177 117 181 121C178 124 174 125.5 170 125.5C171 131 173 135.5 176 139C171 141.5 166 142 160.5 140.5C147 154 125 160 100 160C75 160 53 154 39.5 140.5C34 142 29 141.5 24 139C27 135.5 29 131 30 125.5C26 125.5 22 124 19 121C23 117 26 112 28 105C31 89 38 74 51 60C61 49 78 44 100 44Z';
const LEFT_EAR = 'M39 90C29 62 32 32 42 13C45 7 52 6 57 11C73 24 85 38 93 54L70 90Z';
const RIGHT_EAR = 'M107 54C114 41 122 31 132 23C150 36 165 58 163 90L130 90Z';
const FOLDED_TIP = 'M130 21C143 9 162 14 171 30C178 44 180 58 177 70C175.5 76 169.5 78 164.5 74C148 62 136 44 130 21Z';
const MASK =
  'M100 90C97 72 84 62 68 66C50 71 41 88 42 102C42.5 110 36 117 12 121V182H188V121C163.5 117 157.5 110 158 102C159 88 150 71 132 66C116 62 103 72 100 90Z';
const COLLAR = 'M44 140C50 170 73 185 100 185S150 170 156 140Z';
const NOSE =
  'M100 109C107 109 111.5 111.5 111.5 115.5C111.5 120 105 124.5 100 124.5S88.5 120 88.5 115.5C88.5 111.5 93 109 100 109Z';
const LEFT_EAR_INSIDE = 'M43.5 70C40 49 42 33 48.5 21C62 32 72 43 79.5 55C65 57 53 62 43.5 70Z';
const RIGHT_EAR_INSIDE = 'M118 56C123 45 129 36 135 29.5C146 41 155 57 158 74C147 64 133 58 118 56Z';
const MOUTH = 'M87.5 131.5C92 134.2 108 134.2 112.5 131.5C112.5 143.5 107.2 150 100 150S87.5 143.5 87.5 131.5Z';

export function ScoutFace() {
  return (
    <svg viewBox="-3 -3 206 206" aria-hidden="true" className="scout-face">
      <CharacterShape d={COLLAR} fill="var(--scout-collar)" light={0} shade={0.12} reach={7}>
        <g opacity=".38">
          <CharacterLine d="M53 158C63 173 80 180 100 180" width={2.6} color="var(--character-light)" />
        </g>
      </CharacterShape>
      <HeartTag />
      {[LEFT_EAR, RIGHT_EAR, HEAD].map((d) => (
        <CharacterLine key={d} d={d} width={12.5} />
      ))}
      <CharacterShape d={LEFT_EAR} fill="var(--scout-fur)" light={0.2} shade={0} reach={7} outline={0} />
      <LeftEarInside />
      <path d={RIGHT_EAR} fill="var(--scout-fur)" />
      <path d={RIGHT_EAR_INSIDE} fill="var(--scout-ear)" />
      <CharacterShape d={HEAD} fill="var(--scout-fur)" light={0} shade={0.13} reach={7} outline={0}>
        <path d={FOLDED_TIP} transform="translate(-3.5 7)" fill="var(--character-ink)" opacity=".16" />
        <path d={MASK} fill="var(--character-light)" />
      </CharacterShape>
      <CharacterShape d={FOLDED_TIP} fill="var(--scout-fold)" light={0.2} shade={0.1} reach={5} />
      <Blush x={47} y={128} />
      <Blush x={153} y={128} />
      <OpenEye x={66.5} y={106.5} size={1.22} />
      <ClosedEye x={133.5} y={107.5} size={1.16} curve="up" />
      <OpenMouth />
      <CharacterLine d="M100 124V128M100 128C98 134.5 86 135 83 127.5M100 128C102 134.5 114 135 117 127.5" />
      <path d={NOSE} fill="var(--character-ink)" />
      <ellipse cx="96.5" cy="113" rx="4.6" ry="1.9" fill="var(--character-light)" opacity=".85" />
    </svg>
  );
}

/** The shade follows the edge of the ear. */
function LeftEarInside() {
  const inside = useId();
  return (
    <>
      <path d={LEFT_EAR_INSIDE} fill="var(--scout-ear)" />
      <clipPath id={inside}>
        <path d={LEFT_EAR_INSIDE} />
      </clipPath>
      <g clipPath={`url(#${inside})`}>
        <path
          d={`M-50-50H250V250H-50Z${LEFT_EAR_INSIDE}`}
          fillRule="evenodd"
          transform="translate(7 5)"
          fill="var(--scout-ear-deep)"
          opacity=".6"
        />
      </g>
    </>
  );
}

function OpenMouth() {
  return (
    <>
      <path d={MOUTH} fill="var(--scout-mouth)" />
      <path
        d="M92.3 144C95.3 139.5 104.7 139.5 107.7 144C105.8 147.3 103.2 148.3 100 148.3S94.2 147.3 92.3 144Z"
        fill="var(--scout-tongue)"
      />
      <CharacterLine d={MOUTH} width={3.6} />
    </>
  );
}

function HeartTag() {
  const outline = { stroke: 'var(--character-ink)', fill: 'var(--character-ink)', strokeWidth: 8.5 } as const;
  return (
    <g transform="translate(100 182) scale(1.2) translate(-18 -18.5)" strokeLinejoin="round">
      <path {...HEART_BACK_CARD} {...outline} />
      <path {...HEART_FRONT_CARD} {...outline} />
      <path {...HEART_BACK_CARD} fill="var(--scout-tag-coral)" />
      <path {...HEART_FRONT_CARD} fill="var(--scout-tag-indigo)" />
      <path d="M9.5 16L14 11.5" stroke="var(--character-light)" strokeWidth="2.6" strokeLinecap="round" opacity=".75" />
    </g>
  );
}
