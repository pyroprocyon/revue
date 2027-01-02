import { useId } from 'react';
import { HEART_BACK_CARD, HEART_FRONT_CARD } from '../../../shared/ui/heartShape';
import { CharacterLine, CharacterShape, Mirrored } from './characterArt';

const SILHOUETTE_LINE = 12.5;
const HEAD =
  'M100 20C134 20 156 40 160 70C162 84 166 94 167 108C169 138 140 157 100 157S31 138 33 108C34 94 38 84 40 70C44 40 66 20 100 20Z';
const EAR = 'M60 48C52 22 28 10 10 22C-9 36-13 70-7 98C-1 124 12 144 30 150C46 154 58 140 62 122Z';
const EAR_INSIDE = 'M52 62C44 42 27 34 15 44C3 55 1 78 7 100C12 119 23 133 34 136C45 137 52 126 54 112Z';
const EAR_FOLD = 'M52 62C44 42 27 34 15 44C8 50 5 60 4 70C18 54 40 54 53 80Z';
const LASHES = 'M55 86Q49.5 84.5 47.5 79.5M52.5 93.5Q47 93.5 44 90';
const BROW = 'M57 67Q65 61 74 65';
/** Open at the top, where the trunk grows out of the face. */
const TRUNK =
  'M82 106C80 122 79 138 85 153C93 173 112 184 132 183C154 182 170 168 173 149C174 139 169 133 161 133S149 138 148 145C147 153 141 158 132 157C122 156 117 148 117 138C116 126 117 114 118 106';
const TRUNK_CREASES = 'M90 124Q97 128 105 126M89 138Q97 142 105 139M95 152Q102 154 109 149M155 140.5Q161 136 167 141';
const MOUTH = 'M61 128Q100 140 139 128C138 143 122 150 100 150S62 143 61 128Z';
const TONGUE = 'M67 143C72 136 82 138 88 144V150Q74 149 67 143ZM133 143C128 136 118 138 112 144V150Q126 149 133 143Z';
const ACE =
  'M-14-30H14C21.5-30 24-27.5 24-20V20C24 27.5 21.5 30 14 30H-14C-21.5 30-24 27.5-24 20V-20C-24-27.5-21.5-30-14-30Z';
const ACE_PLACE = 'translate(184 113) rotate(13)';

/** A baby elephant with the Ace of the 2,500 milestone in her trunk. The colors are in ace-finishes.css. */
export function RemiFace() {
  return (
    <svg viewBox="-17 6 237 184" aria-hidden="true" className="ace-character">
      <CharacterLine d={EAR} width={SILHOUETTE_LINE} />
      <Mirrored>
        <CharacterLine d={EAR} width={SILHOUETTE_LINE} />
      </Mirrored>
      <CharacterLine d={HEAD} width={SILHOUETTE_LINE} />
      <CharacterLine d={TRUNK} width={SILHOUETTE_LINE} />
      <g transform={ACE_PLACE}>
        <CharacterLine d={ACE} width={SILHOUETTE_LINE} />
      </g>
      <Ear />
      <Mirrored>
        <Ear />
      </Mirrored>
      <CharacterShape d={HEAD} fill="var(--remi-skin)" outline={0} shade={0.12} light={0.2} reach={7} />
      <Eye x={66} />
      <Eye x={134} />
      <CheekAndBrow />
      <Mirrored>
        <CheekAndBrow />
      </Mirrored>
      <path d={MOUTH} fill="var(--remi-mouth)" />
      <path d={TONGUE} fill="var(--character-blush)" />
      <CharacterLine d={MOUTH} width={4.8} />
      <BlackDiamondAce />
      <CharacterShape d={TRUNK} fill="var(--remi-skin)" outline={0} shade={0.12} light={0} reach={5} />
      <CharacterLine d={TRUNK} width={4.8} />
      <CharacterLine d={TRUNK_CREASES} width={4} color="var(--remi-crease)" />
    </svg>
  );
}

function Ear() {
  return (
    <>
      <CharacterShape d={EAR} fill="var(--remi-skin)" outline={0} shade={0} light={0.22} reach={7} />
      <path d={EAR_INSIDE} fill="var(--remi-ear)" />
      <path d={EAR_FOLD} fill="var(--remi-ear-fold)" />
    </>
  );
}

function Eye({ x }: Readonly<{ x: number }>) {
  return (
    <g transform={`translate(${x} 94)`}>
      <ellipse rx="13.5" ry="16" fill="var(--character-ink)" />
      <path d="M-9.5 6C-6 14.5 6 14.5 9.5 6C5 11-5 11-9.5 6Z" fill="var(--character-eye-glow)" />
      <circle cx="-3.5" cy="-6" r="5.6" fill="var(--character-light)" />
      <circle cx="5" cy="5" r="2.5" fill="var(--character-light)" />
    </g>
  );
}

function CheekAndBrow() {
  return (
    <>
      <CharacterLine d={LASHES} width={4} />
      <CharacterLine d={BROW} width={4.6} />
      <ellipse cx="54" cy="119" rx="11" ry="6.5" fill="var(--character-blush)" opacity=".6" />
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
