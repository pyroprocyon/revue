import { useId } from 'react';
import { HEART_BACK_CARD, HEART_FRONT_CARD } from '../../../shared/ui/heartShape';
import { Blush, CharacterLine, CharacterShape, Mirrored, OpenEye } from './characterArt';

const SILHOUETTE_LINE = 12.5;
const HEAD =
  'M100 22C130 22 152 40 158 70C160 80 160.5 90 161.5 96C164 105 165 112 162 122C155 143 133 154 100 154C67 154 45 143 38 122C35 112 36 105 38.5 96C39.5 90 40 80 42 70C48 40 70 22 100 22Z';
const EAR = 'M62 50C54 27 32 14 15 26C-3 39-6 72 1 98C6 118 14 137 27 145C40 152 54 142 60 126Z';
const EAR_INSIDE = 'M50 58C43 40 30 32 20 41C9 52 8 77 13 98C17 114 24 126 31 130C40 134 47 126 50 114Z';
const EAR_FOLD = 'M50 58C43 40 30 32 20 41C16 46 13 53 12 61C24 48 40 50 50 72Z';
/** Open at the top, where the trunk grows out of the face. */
const TRUNK =
  'M84.5 107.9C84.4 109.4 83.9 113.6 83.6 117.2C83.4 120.8 83.1 125.1 83.1 129.6C83.2 134.1 82.8 139.2 83.7 144.2C84.6 149.3 86 154.7 88.6 159.7C91.1 164.6 94.7 170.3 99.1 174C103.5 177.7 109.4 180.6 115 182.2C120.6 183.7 127 184 132.6 183.3C138.3 182.5 144 180.6 148.8 177.5C153.6 174.4 158.7 168.3 161.6 164.6C164.6 160.8 165.7 156.5 166.5 154.8A12 12 0 0 0 145.5 143.2C144.7 144.5 142.1 149.4 140.6 151.3C139.2 153.2 138.6 153.6 136.7 154.5C134.8 155.3 131.3 156.2 129.1 156.3C126.9 156.4 125.3 155.8 123.6 155.1C121.9 154.4 120.1 153.3 118.9 152C117.7 150.7 117.3 149.3 116.6 147.3C115.9 145.3 115.1 142.9 114.8 140C114.5 137.2 114.7 133.6 114.7 130.1C114.8 126.6 114.9 122.5 115 119.2C115.1 115.8 115.4 111.6 115.5 110.1';
const TRUNK_CREASES =
  'M91 124C96 126.5 102 126.5 107 124.5M90.5 135.5C95.5 138 101 138 106 136M92 147.5C97 149 102 148 106.5 145.5';
const BROWS = 'M55.5 68C60 64.5 66.5 64.5 70.5 67M144.5 68C140 64.5 133.5 64.5 129.5 67';
const MOUTH = 'M65 127C67 141 77 147 87 143.5L85 131C78 132.5 70 131 65 127Z';
const TONGUE = 'M71.5 139.5C75 136 82 136.5 86.4 140L87 143C81 145.5 75 144 71.5 139.5Z';
const ACE =
  'M-14-30H14C21.5-30 24-27.5 24-20V20C24 27.5 21.5 30 14 30H-14C-21.5 30-24 27.5-24 20V-20C-24-27.5-21.5-30-14-30Z';
const ACE_PLACE = 'translate(174.5 119) rotate(11)';

/** A baby elephant with the Ace of the 2,500 milestone in her trunk. The colors are in ace-finishes.css. */
export function RemiFace() {
  return (
    <svg viewBox="-12 6 224 194" aria-hidden="true" className="ace-character">
      <CharacterLine d={EAR} width={SILHOUETTE_LINE} />
      <Mirrored>
        <CharacterLine d={EAR} width={SILHOUETTE_LINE} />
      </Mirrored>
      <CharacterLine d={HEAD} width={SILHOUETTE_LINE} />
      <CharacterLine d={TRUNK} width={SILHOUETTE_LINE} />
      <g transform={ACE_PLACE}>
        <CharacterLine d={ACE} width={SILHOUETTE_LINE} />
      </g>
      <Ear light={0.24} />
      <Mirrored>
        <Ear light={0} />
      </Mirrored>
      <CharacterShape d={HEAD} fill="var(--remi-skin)" outline={0} shade={0.12} light={0.2} reach={7} />
      <OpenEye x={64.5} y={92} size={1.3} />
      <OpenEye x={135.5} y={92} size={1.3} />
      <CharacterLine d={BROWS} width={4} />
      <Blush x={52} y={116} />
      <path d={MOUTH} fill="var(--remi-mouth)" />
      <path d={TONGUE} fill="var(--character-blush)" />
      <CharacterLine d={MOUTH} width={4} />
      <BlackDiamondAce />
      <CharacterShape d={TRUNK} fill="var(--remi-skin)" outline={0} shade={0.12} light={0} reach={4.5} />
      <CharacterLine d={TRUNK} />
      <CharacterLine d={TRUNK_CREASES} width={3.2} />
    </svg>
  );
}

function Ear({ light }: Readonly<{ light: number }>) {
  return (
    <>
      <CharacterShape d={EAR} fill="var(--remi-skin)" outline={0} shade={0} light={light} />
      <path d={EAR_INSIDE} fill="var(--remi-ear)" />
      <path d={EAR_FOLD} fill="var(--remi-ear-fold)" />
    </>
  );
}

const RIM = ['cyan', 'violet', 'pink', 'amber', 'green'].map(spectrumColor);
const FACE = ['var(--gem-3)', 'var(--gem-2)', 'var(--gem-1)'];
const HEART_BACK = ['pink', 'amber'].map(spectrumColor);
const HEART_FRONT = ['cyan', 'violet'].map(spectrumColor);

function spectrumColor(name: string) {
  return `var(--ace-spectrum-${name})`;
}

/** The heart is brighter than on the shelf, because the whole Ace is 13 px wide on a phone. */
function BlackDiamondAce() {
  const id = useId();
  return (
    <g data-finish="spectrum" transform={ACE_PLACE}>
      <DiagonalGradient id={`${id}-rim`} colors={RIM} />
      <DiagonalGradient id={`${id}-face`} colors={FACE} />
      <DiagonalGradient id={`${id}-back`} colors={HEART_BACK} />
      <DiagonalGradient id={`${id}-front`} colors={HEART_FRONT} />
      <CharacterLine d={ACE} width={5} />
      <path d={ACE} fill={`url(#${id}-rim)`} />
      <path d={ACE} transform="scale(.83 .865)" fill={`url(#${id}-face)`} />
      <g transform="translate(0 -3) scale(1.2) translate(-18 -18.5)">
        <path {...HEART_BACK_CARD} fill={`url(#${id}-back)`} />
        <path {...HEART_FRONT_CARD} fill={`url(#${id}-front)`} />
      </g>
    </g>
  );
}

function DiagonalGradient({ id, colors }: Readonly<{ id: string; colors: readonly string[] }>) {
  return (
    <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
      {colors.map((color, index) => (
        <stop key={color} offset={index / (colors.length - 1)} stopColor={color} />
      ))}
    </linearGradient>
  );
}
