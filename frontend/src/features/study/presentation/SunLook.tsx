import { useId } from 'react';
import { FACE_ABOVE_WORDS, scatterDots } from './foilShapes';
import { AROUND_THE_FACE, CharacterPaint, CrownStone, IN_THE_MIDDLE, Sky, Stops } from './lookArt';
import type { RoyalLook } from './RoyalCard';
import { Dots, WHOLE_CARD } from './RoyalFoil';

const EMBERS = scatterDots(71, 120, 4.2);
const SUN_RADIUS = 104;
const FLAMES_START_AT = 96;
const FLAMES = 12;

type Flames = Readonly<{ from: number; to: number; halfWidth: number; turnedBy: number }>;

function pointAt(distance: number, turn: number) {
  return `${(FACE_ABOVE_WORDS.x + distance * Math.cos(turn)).toFixed(1)} ${(FACE_ABOVE_WORDS.y + distance * Math.sin(turn)).toFixed(1)}`;
}

function straightFlame({ from, to, halfWidth: half }: Flames, turn: number) {
  return `M${pointAt(from, turn - half)}L${pointAt(to, turn)}L${pointAt(from, turn + half)}Z`;
}

function curvedFlame({ from, to, halfWidth: half }: Flames, turn: number) {
  const middle = (from + to) / 2;
  const nearTheTip = (from + 2 * to) / 3;
  return [
    `M${pointAt(from, turn - half)}`,
    `C${pointAt(middle, turn - 1.5 * half)} ${pointAt(nearTheTip, turn + 0.2 * half)} ${pointAt(to, turn + 0.5 * half)}`,
    `C${pointAt(nearTheTip, turn + 1.4 * half)} ${pointAt(middle, turn + 0.3 * half)} ${pointAt(from, turn + half)}Z`,
  ].join('');
}

function aroundTheSun(shape: (flames: Flames, turn: number) => string, flames: Flames) {
  return Array.from({ length: FLAMES }, (_, index) =>
    shape(flames, ((index + flames.turnedBy) * 2 * Math.PI) / FLAMES),
  ).join('');
}

const SHORT_FLAMES = aroundTheSun(straightFlame, { from: FLAMES_START_AT, to: 158, halfWidth: 0.17, turnedBy: 0.5 });
const LONG_FLAMES = aroundTheSun(curvedFlame, { from: FLAMES_START_AT, to: 180, halfWidth: 0.18, turnedBy: 0 });
const FLAME_HEARTS = aroundTheSun(curvedFlame, { from: 100, to: 154, halfWidth: 0.085, turnedBy: 0.02 });

const STONE_RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

function SunScene({ paintId }: Readonly<{ paintId: string }>) {
  const id = useId();
  return (
    <>
      <defs>
        <CharacterPaint id={`${paintId}hair`} colors="sun-hair" steps={4} x1={60} y1={60} x2={120} y2={125} />
        <CharacterPaint id={`${paintId}crown`} colors="look-gold" steps={5} x1={40} y1={0} x2={150} y2={92} />
        <CharacterPaint id={`${paintId}band`} colors="sun-band" steps={3} x1={42} y1={70} x2={158} y2={92} />
        <radialGradient id={`${id}sun`} {...AROUND_THE_FACE} r={SUN_RADIUS}>
          <Stops colors="sun-face" at={[0, 0.62, 0.84, 1]} />
        </radialGradient>
        <radialGradient id={`${id}flame`} {...AROUND_THE_FACE} r="172">
          <Stops colors="sun-flame" at={[0.5, 0.72, 1]} />
        </radialGradient>
        <radialGradient id={`${id}glow`}>
          <Stops colors="sun-glow" at={[0.4, 0.72, 1]} opacity={[0.95, 0.45, 0]} />
        </radialGradient>
        <linearGradient id={`${id}ring`} x2="1" y2="1">
          <Stops colors="sun-ring" at={[0, 0.25, 0.5, 0.75, 1]} />
        </linearGradient>
      </defs>
      <Sky look="sun" at={[0, 0.4, 0.7, 1]} faintest={0.4} />
      <circle {...IN_THE_MIDDLE} r="190" fill={`url(#${id}glow)`} />
      <g stroke="var(--sun-line)" strokeLinejoin="round">
        <path d={SHORT_FLAMES} fill="var(--sun-short-flame)" strokeWidth="2.6" />
        <path d={LONG_FLAMES} fill={`url(#${id}flame)`} strokeWidth="2.8" />
      </g>
      <path d={FLAME_HEARTS} fill="var(--sun-face-2)" opacity=".5" />
      <circle {...IN_THE_MIDDLE} r={SUN_RADIUS} fill={`url(#${id}sun)`} stroke="var(--sun-line)" strokeWidth="3" />
      <circle {...IN_THE_MIDDLE} r={SUN_RADIUS - 6} fill="none" stroke={`url(#${id}ring)`} strokeWidth="4" />
      <Dots dots={EMBERS} />
    </>
  );
}

function DarkFoot() {
  const id = useId();
  return (
    <>
      <linearGradient id={id} x2="0" y2="1">
        <Stops colors="sun-foot" at={[0, 0.5, 1]} opacity={[0, 0.86, 0.97]} />
      </linearGradient>
      <rect y="226" width={WHOLE_CARD.width} height="154" fill={`url(#${id})`} />
    </>
  );
}

function SunStone() {
  return (
    <CrownStone look="sun">
      <g fill="var(--sun-stone-ray)" stroke="var(--sun-stone-ray)" strokeWidth="1.2" strokeLinejoin="round">
        {STONE_RAYS.map((degrees) => (
          <path key={degrees} d="M-2.9-7.5L0-14.4L2.9-7.5Z" transform={`rotate(${degrees})`} />
        ))}
      </g>
      <circle r="6.2" fill="var(--look-pale-gold)" />
    </CrownStone>
  );
}

export const SUN: RoyalLook = { name: 'sun', Scene: SunScene, Foreground: DarkFoot, Stone: SunStone };
