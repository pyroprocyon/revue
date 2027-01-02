import { between, type Random } from './seededRandom';

export const SILVER = { hue: 190, lightness: 0.95, chroma: 0.02 };
/** Hues from red through gold and green to sky blue. Purple and indigo stay out, because the day card above has them. */
export const HUES = [
  { hue: 29, lightness: 0.72, chroma: 0.17 },
  { hue: 44, lightness: 0.77, chroma: 0.14 },
  { hue: 64, lightness: 0.82, chroma: 0.14 },
  { hue: 88, lightness: 0.88, chroma: 0.14 },
  { hue: 130, lightness: 0.87, chroma: 0.14 },
  { hue: 178, lightness: 0.86, chroma: 0.12 },
  { hue: 226, lightness: 0.83, chroma: 0.1 },
  SILVER,
];
const HUE_SPREAD = 9;
const FIRST_HUE = 20;
const LAST_HUE = 235;

export function mixInk(random: Random, { hue, lightness, chroma }: (typeof HUES)[number]) {
  const shade = hue + between(random, -HUE_SPREAD, HUE_SPREAD);
  const tipShade = shade + between(random, -40, 20);
  const shadeOf = (light: number, strength: number, at: number) =>
    `oklch(${light.toFixed(2)} ${strength.toFixed(3)} ${at.toFixed(0)})`;
  return {
    core: shadeOf(0.99, chroma * 0.15, shade),
    body: shadeOf(lightness, chroma, shade),
    tip: shadeOf(Math.min(0.95, lightness + 0.05), chroma * 0.75, Math.max(FIRST_HUE, Math.min(LAST_HUE, tipShade))),
    light: shadeOf(lightness - 0.1, chroma, shade),
  };
}
