export const FOIL = { width: 272, height: 380 } as const;
const FULL_TURN = 2 * Math.PI;
const PAST_THE_CORNERS = 420;
const BEAM_COLORS = 12;
const BEAM_COLOR_ROUNDS = 3;
const STAR_POINTS = 16;
const STAR_REACH = [1, 0.2, 0.46, 0.2];

export type Spot = Readonly<{ x: number; y: number; radius: number }>;

function sameNumbersFrom(seed: number) {
  let last = seed;
  return () => {
    last = (last * 16_807) % 2_147_483_647;
    return (last - 1) / 2_147_483_646;
  };
}

export function scatterDots(seed: number, count: number, largest: number) {
  const next = sameNumbersFrom(seed);
  return Array.from({ length: count }, () => {
    const isLarge = next() < 0.2;
    const radius = largest * (isLarge ? 0.7 + next() * 0.5 : 0.18 + next() * 0.3);
    return { x: next() * FOIL.width, y: next() * FOIL.height, radius, opacity: 0.35 + next() * 0.65 };
  });
}

export function spreadBeams(seed: number, center: Readonly<{ x: number; y: number }>) {
  const next = sameNumbersFrom(seed);
  const edgeAt = (turn: number) =>
    `${(center.x + PAST_THE_CORNERS * Math.cos(turn)).toFixed(1)} ${(center.y + PAST_THE_CORNERS * Math.sin(turn)).toFixed(1)}`;
  const beams: { d: string; color: number; opacity: number }[] = [];
  let turn = 0;
  while (turn < FULL_TURN) {
    const end = Math.min(turn + 0.025 + next() * 0.085, FULL_TURN);
    beams.push({
      d: `M${center.x} ${center.y}L${edgeAt(turn)}L${edgeAt(end)}Z`,
      color: Math.floor((turn / FULL_TURN) * BEAM_COLORS * BEAM_COLOR_ROUNDS) % BEAM_COLORS,
      opacity: 0.2 + next() * 0.66,
    });
    turn = end + 0.012 + next() * 0.05;
  }
  return beams;
}

/** The face of a card with words under it is a little higher than the middle. */
export const FACE_ABOVE_WORDS = { x: FOIL.width / 2, y: 150 } as const;
export const BEAMS_ABOVE_WORDS = spreadBeams(57, FACE_ABOVE_WORDS);

export function starShape({ x, y, radius }: Spot) {
  const points = Array.from({ length: STAR_POINTS }, (_, index) => {
    const reach = radius * STAR_REACH[index % STAR_REACH.length]!;
    const turn = (FULL_TURN * index) / STAR_POINTS - FULL_TURN / 4;
    return `${(x + reach * Math.cos(turn)).toFixed(1)} ${(y + reach * Math.sin(turn)).toFixed(1)}`;
  });
  return `M${points.join('L')}Z`;
}
