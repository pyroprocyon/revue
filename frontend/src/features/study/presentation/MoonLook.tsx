import { useId } from 'react';
import { FACE_ABOVE_WORDS, scatterDots } from './foilShapes';
import { CharacterPaint, CrownStone, IN_THE_MIDDLE, Sky, Stops, Twinkle } from './lookArt';
import type { RoyalLook } from './RoyalCard';
import { Dots, WHOLE_CARD } from './RoyalFoil';

const STARS = scatterDots(71, 120, 4.2);
const STARS_IN_HER_HAIR = [
  { x: 24, y: 110, size: 1.9 },
  { x: 34, y: 140, size: 1.2 },
  { x: 30, y: 165, size: 2.1 },
  { x: 50, y: 185, size: 1.5 },
  { x: 64, y: 176, size: 2 },
  { x: 20, y: 128, size: 1.1 },
  { x: 44, y: 122, size: 1.4 },
  { x: 78, y: 196, size: 1.7 },
  { x: 70, y: 84, size: 1.5 },
  { x: 88, y: 80, size: 1.1 },
  { x: 112, y: 82, size: 1.7 },
  { x: 130, y: 86, size: 1.2 },
  { x: 146, y: 96, size: 1.6 },
  { x: 57, y: 96, size: 1.4 },
  { x: 150, y: 76, size: 1.3 },
  { x: 48, y: 74, size: 1.7 },
  { x: 166, y: 130, size: 1.8 },
  { x: 158, y: 160, size: 1.4 },
  { x: 140, y: 184, size: 1.9 },
  { x: 122, y: 196, size: 1.3 },
] as const;
const STARS_BESIDE_THE_COUNT = [
  { x: 30, y: 338, size: 3.4 },
  { x: 58, y: 360, size: 2.2 },
  { x: 216, y: 352, size: 2.4 },
  { x: 242, y: 334, size: 3.2 },
  { x: 228, y: 366, size: 1.8 },
  { x: 44, y: 318, size: 1.6 },
  { x: 252, y: 360, size: 1.7 },
] as const;

const MOON_RADIUS = 121;
/** Inside the bright edge of the moon, so no crater runs past it. */
const CRATERS_END_AT = 114.5;
const CRATERS_FROM_THE_MIDDLE = 107;
/** Only where the moon shows beside her hair. */
const CRATERS = [
  { degrees: 205, radius: 7 },
  { degrees: 190, radius: 13 },
  { degrees: 170, radius: 6 },
  { degrees: 156, radius: 11 },
  { degrees: 141, radius: 5 },
  { degrees: -27, radius: 11 },
  { degrees: -8, radius: 6 },
  { degrees: 9, radius: 13 },
  { degrees: 27, radius: 7 },
  { degrees: 40, radius: 10 },
].map(({ degrees, radius }) => {
  const turn = (degrees * Math.PI) / 180;
  return {
    degrees,
    x: FACE_ABOVE_WORDS.x + CRATERS_FROM_THE_MIDDLE * Math.cos(turn),
    y: FACE_ABOVE_WORDS.y + CRATERS_FROM_THE_MIDDLE * Math.sin(turn),
    radius,
  };
});

const CRESCENT = 'M4-18A18 18 0 1 0 18 5A14.5 14.5 0 1 1 4-18Z';

function MoonScene({ paintId }: Readonly<{ paintId: string }>) {
  const id = useId();
  return (
    <>
      <defs>
        <CharacterPaint id={`${id}night`} colors="moon-hair" steps={5} x1={60} y1={0} x2={130} y2={210} />
        <pattern id={`${paintId}hair`} width="200" height="240" patternUnits="userSpaceOnUse">
          <rect width="200" height="240" fill={`url(#${id}night)`} />
          {STARS_IN_HER_HAIR.map((star) => (
            <Twinkle key={star.x} {...star} />
          ))}
        </pattern>
        <CharacterPaint id={`${paintId}crown`} colors="moon-crown" steps={6} x1={42} y1={0} x2={158} y2={66} />
        <CharacterPaint id={`${paintId}band`} colors="look-gold" steps={5} x1={40} y1={0} x2={150} y2={92} />
        <linearGradient id={`${id}moon`} x2="1" y2="1">
          <Stops colors="moon-face" at={[0, 0.22, 0.42, 0.6, 0.8, 1]} />
        </linearGradient>
        <radialGradient id={`${id}glow`}>
          <Stops colors="moon-glow" at={[0.55, 0.7, 1]} opacity={[0.95, 0.6, 0]} />
        </radialGradient>
        <clipPath id={`${id}inside`}>
          <circle {...IN_THE_MIDDLE} r={CRATERS_END_AT} />
        </clipPath>
      </defs>
      <Sky look="moon" at={[0, 0.42, 0.78, 1]} faintest={0.35} />
      <circle {...IN_THE_MIDDLE} r="158" fill={`url(#${id}glow)`} />
      <circle {...IN_THE_MIDDLE} r={MOON_RADIUS} fill={`url(#${id}moon)`} stroke="var(--moon-line)" strokeWidth="3" />
      <circle
        {...IN_THE_MIDDLE}
        r={MOON_RADIUS - 4.5}
        fill="none"
        stroke="var(--foil-light)"
        strokeWidth="3.5"
        opacity=".95"
      />
      <g clipPath={`url(#${id}inside)`}>
        {CRATERS.map(({ degrees, x, y, radius }) => (
          <g key={degrees}>
            <circle cx={x} cy={y} r={radius} fill="var(--moon-crater)" opacity=".52" />
            <circle
              cx={x + radius * 0.16}
              cy={y + radius * 0.2}
              r={radius * 0.8}
              fill="var(--foil-light)"
              opacity=".34"
            />
          </g>
        ))}
      </g>
      <Dots dots={STARS} />
    </>
  );
}

function Clouds() {
  const id = useId();
  return (
    <>
      <defs>
        <linearGradient id={`${id}cloud`} x2="1" y2="1">
          <Stops colors="moon-cloud" at={[0, 0.3, 0.55, 0.8, 1]} />
        </linearGradient>
        <linearGradient id={`${id}foot`} x2="0" y2="1">
          <Stops colors="moon-foot" at={[0, 0.55, 1]} opacity={[0, 0.72, 0.95]} />
        </linearGradient>
      </defs>
      <g stroke="var(--moon-line)" strokeWidth="2.4">
        <path d={cloudAt(258)} fill={`url(#${id}cloud)`} opacity=".96" />
        <path d={cloudAt(286)} fill="var(--moon-cloud-near)" />
        <path d={cloudAt(318)} fill="var(--moon-cloud-nearest)" />
      </g>
      <rect y="236" width={WHOLE_CARD.width} height="144" fill={`url(#${id}foot)`} opacity=".62" />
      {STARS_BESIDE_THE_COUNT.map((star) => (
        <Twinkle key={star.x} {...star} />
      ))}
    </>
  );
}

function cloudAt(top: number) {
  return `M-10 ${top + 16}q6-24 30-18q8-24 34-14q16-16 34 2q18-14 36 0q18-16 36 0q18-18 38-2q26-12 34 12q24-4 34 20q18-14 32 6V400H-10Z`;
}

function MoonStone() {
  return (
    <CrownStone look="moon">
      <path d={CRESCENT} transform="translate(-.4 .8) scale(.66)" fill="var(--look-pale-gold)" />
      <Twinkle x={6.4} y={-5} size={2.1} />
    </CrownStone>
  );
}

export const MOON: RoyalLook = { name: 'moon', Scene: MoonScene, Foreground: Clouds, Stone: MoonStone };
