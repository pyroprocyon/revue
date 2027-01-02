import { dot, round } from './fireworkShapes';
import { seededRandom } from './seededRandom';

export const LAKE_WIDTH = 1600;
const CABINS = [-470, -330, -148, -121, -62, 38, 92, 131, 300, 420].map((x) => LAKE_WIDTH / 2 + x);

const NEAR_PINES = [
  { x: 3, height: 58 },
  { x: 13, height: 74 },
  { x: 23, height: 50 },
  { x: 32, height: 62 },
  { x: 41, height: 38 },
  { x: 49, height: 27 },
  { x: 57, height: 18 },
];

function pine(x: number, foot: number, height: number) {
  const tiers = Math.max(4, Math.round(height / 6));
  let leftSide = '';
  let rightSide = '';
  for (let tier = 1; tier <= tiers; tier++) {
    const y = foot - height + (height * 0.92 * tier) / tiers;
    const reach = height * 0.2 * (tier / tiers) ** 0.85;
    const notch = round(y - height * 0.035);
    leftSide += `L${round(x - reach)} ${round(y)}L${round(x - reach * 0.45)} ${notch}`;
    rightSide = `L${round(x + reach * 0.45)} ${notch}L${round(x + reach)} ${round(y)}${rightSide}`;
  }
  const trunk = `L${round(x - height * 0.02)} ${round(foot)}H${round(x + height * 0.02)}`;
  return `M${round(x)} ${round(foot - height)}${leftSide}${trunk}${rightSide}Z`;
}

function drawFarShore() {
  const random = seededRandom(23);
  let shore = `M0 40V30H${LAKE_WIDTH}V40Z`;
  for (let x = 2; x < LAKE_WIDTH; x += 3.4 + random() * 3.2) {
    const fromMiddle = Math.min(1, Math.abs(x - LAKE_WIDTH / 2) / 190);
    shore += pine(x, 32, 6 + fromMiddle * 7 + random() * (4 + fromMiddle * 5));
  }
  return shore;
}

function drawStars() {
  const random = seededRandom(37);
  let faint = '';
  let bright = '';
  for (let star = 0; star < 260; star++) {
    const x = random() * LAKE_WIDTH;
    const bandY = 74 - ((x % 420) / 420) * 66;
    const y = star % 3 === 0 ? random() * 110 : bandY + (random() + random() - 1) * 26;
    faint += dot({ x, y }, 0.35 + random() * 0.4);
    if (star % 5 === 0) bright += dot({ x: random() * LAKE_WIDTH, y: random() * 86 }, 0.75 + random() * 0.55);
  }
  return { faint, bright };
}

const bar = (x: number, y: number, width: number, height: number) =>
  `M${round(x)} ${round(y)}h${round(width)}v${height}h-${round(width)}Z`;

function drawRipples() {
  const random = seededRandom(53);
  let ripples = '';
  for (let ripple = 0; ripple < 46; ripple++) {
    ripples += bar(random() * LAKE_WIDTH, 3 + random() ** 1.3 * 40, 8 + random() * 26, 0.8);
  }
  return ripples;
}

export const drawLake = () => ({
  stars: drawStars(),
  farShore: drawFarShore(),
  nearPines: NEAR_PINES.map(({ x, height }) => pine(x, 84, height)).join(''),
  ripples: drawRipples(),
  cabinLights: CABINS.map((x) => bar(x, 28.4, 1.7, 1.9)).join(''),
  cabinReflections: CABINS.map((x) => bar(x, 2.5, 1.7, 7)).join(''),
});
