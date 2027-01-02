import { HUES, SILVER, mixInk } from './fireworkInks';
import { between, seededRandom, shuffled, type Random } from './seededRandom';

type Point = { x: number; y: number };

/** One ring of sparks. Lengths are in the units of the burst's 120-unit view box. */
type Shell = Readonly<{
  sparks: number;
  reach: number;
  variation: number;
  fall: number;
  width: number;
  startsAt: number;
  tipRadius: number;
  ink: InkName;
  embers?: number;
  arms?: number;
  flatness?: number;
}>;

type InkName = 'main' | 'accent' | 'silver';

const KINDS = {
  chrysanthemum: [
    {
      sparks: 54,
      reach: 50,
      variation: 0.2,
      fall: 7,
      width: 0.55,
      startsAt: 0.22,
      tipRadius: 1,
      embers: 2,
      ink: 'main',
    },
    { sparks: 34, reach: 33, variation: 0.18, fall: 4, width: 0.5, startsAt: 0.2, tipRadius: 1.05, ink: 'accent' },
    { sparks: 20, reach: 18, variation: 0.2, fall: 1, width: 0.5, startsAt: 0.1, tipRadius: 0.8, ink: 'silver' },
  ],
  willow: [
    {
      sparks: 30,
      reach: 44,
      variation: 0.3,
      fall: 30,
      width: 0.7,
      startsAt: 0.08,
      tipRadius: 0.9,
      embers: 3,
      ink: 'main',
    },
    { sparks: 16, reach: 24, variation: 0.3, fall: 8, width: 0.5, startsAt: 0.1, tipRadius: 0.8, ink: 'silver' },
  ],
  peony: [
    { sparks: 26, reach: 46, variation: 0.05, fall: 4, width: 0.5, startsAt: 0.6, tipRadius: 1.9, ink: 'main' },
    { sparks: 18, reach: 31, variation: 0.05, fall: 2, width: 0.5, startsAt: 0.6, tipRadius: 1.6, ink: 'silver' },
    { sparks: 9, reach: 15, variation: 0.05, fall: 1, width: 0.4, startsAt: 0.5, tipRadius: 1.3, ink: 'accent' },
  ],
  palm: [
    {
      sparks: 13,
      reach: 46,
      variation: 0.16,
      fall: 18,
      width: 1.5,
      startsAt: 0.06,
      tipRadius: 1.7,
      embers: 3,
      ink: 'main',
    },
    { sparks: 16, reach: 20, variation: 0.2, fall: 2, width: 0.5, startsAt: 0.1, tipRadius: 0.9, ink: 'accent' },
  ],
  saturn: [
    {
      sparks: 35,
      reach: 46,
      variation: 0.02,
      fall: 1,
      width: 0.4,
      startsAt: 0.9,
      tipRadius: 1.5,
      flatness: 0.34,
      ink: 'accent',
    },
    { sparks: 28, reach: 32, variation: 0.1, fall: 3, width: 0.55, startsAt: 0.25, tipRadius: 1.4, ink: 'main' },
    { sparks: 12, reach: 15, variation: 0.1, fall: 1, width: 0.5, startsAt: 0.2, tipRadius: 1, ink: 'silver' },
  ],
  crossette: [
    {
      sparks: 13,
      reach: 39,
      variation: 0.08,
      fall: 5,
      width: 0.7,
      startsAt: 0.2,
      tipRadius: 1.2,
      arms: 4,
      ink: 'main',
    },
    { sparks: 17, reach: 21, variation: 0.15, fall: 2, width: 0.5, startsAt: 0.2, tipRadius: 1, ink: 'accent' },
  ],
} satisfies Record<string, readonly Shell[]>;

type Kind = keyof typeof KINDS;
const KIND_NAMES = Object.keys(KINDS) as Kind[];

/** How far across and how high a firework of each size fits, as percentages of the air above the water. */
const LOWEST_CENTER = 55;
const CENTER_PER_SIZE = 44;
const WILLOW_RISES_BY = 8;
const LARGEST_TILT = 14;
const LARGEST_RING_TILT = 34;
const EDGE_ROOM = 3;

const REACH_OF_LISTED_FALL = 46;
const SPARKS_PER_GLINT = 6;
const ARM_LENGTH = 6;

/** Spreads neighboring study days far apart, so tomorrow's show looks nothing like today's. */
function daySeed(day: number) {
  let mixed = Math.imul(day ^ 0x5bd1e995, 0x9e3779b1);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 13), 0xc2b2ae35);
  return ((mixed ^ (mixed >>> 16)) >>> 2) + 1;
}

export const round = (value: number) => Math.round(value * 10) / 10;

const glint = ({ x, y }: Point) =>
  `M${round(x)} ${round(y - 5.7)}l.52 5.18 3.47 .52-3.47 .52-.52 5.18-.52-5.18-3.47-.52 3.47-.52Z`;

export function dot({ x, y }: Point, radius: number) {
  const [r, diameter] = [round(radius), round(2 * radius)];
  return `M${round(x - radius)} ${round(y)}a${r} ${r} 0 1 0 ${diameter} 0a${r} ${r} 0 1 0 -${diameter} 0Z`;
}

function sparkAt(angle: number, distance: number, { fall, flatness = 1 }: Shell): Point {
  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance * flatness + fall * (distance / REACH_OF_LISTED_FALL) ** 2,
  };
}

function streak(angle: number, from: number, to: number, shell: Shell) {
  const { width } = shell;
  const start = sparkAt(angle, from, shell);
  const middle = sparkAt(angle, (from + to) / 2, shell);
  const end = sparkAt(angle, to, shell);
  const bend = { x: 2 * middle.x - (start.x + end.x) / 2, y: 2 * middle.y - (start.y + end.y) / 2 };
  const length = Math.hypot(end.x - bend.x, end.y - bend.y) || 1;
  const side = { x: (-(end.y - bend.y) / length) * width, y: ((end.x - bend.x) / length) * width };
  const point = (x: number, y: number) => `${round(x)} ${round(y)}`;
  return [
    `M${point(start.x, start.y)}`,
    `Q${point(bend.x + side.x / 2, bend.y + side.y / 2)} ${point(end.x + side.x, end.y + side.y)}`,
    `L${point(end.x - side.x, end.y - side.y)}`,
    `Q${point(bend.x - side.x / 2, bend.y - side.y / 2)} ${point(start.x, start.y)}Z`,
  ].join('');
}

function splitTip({ x, y }: Point, angle: number, arms: number) {
  let drawn = '';
  for (let arm = 0; arm < arms; arm++) {
    const turn = angle + Math.PI / 4 + (arm / arms) * 2 * Math.PI;
    const end = { x: x + Math.cos(turn) * ARM_LENGTH, y: y + Math.sin(turn) * ARM_LENGTH };
    const side = { x: Math.sin(turn) * 0.45, y: -Math.cos(turn) * 0.45 };
    drawn += `M${round(x)} ${round(y)}L${round(end.x + side.x)} ${round(end.y + side.y)}L${round(end.x - side.x)} ${round(end.y - side.y)}Z`;
    drawn += dot(end, 0.9);
  }
  return drawn;
}

function drawShell(shell: Shell, random: Random) {
  const { sparks, reach, variation, startsAt, tipRadius, ink, embers = 0, arms = 0 } = shell;
  const turn = random() * Math.PI;
  let glints = '';
  let streaks = '';
  let tips = '';
  let emberDots = '';
  for (let spark = 0; spark < sparks; spark++) {
    const angle = turn + ((spark + (random() - 0.5) * (variation * 2)) / sparks) * 2 * Math.PI;
    const length = reach * (1 - random() * variation);
    const end = sparkAt(angle, length, shell);
    streaks += streak(angle, length * startsAt, length, shell);
    tips += dot(end, tipRadius * (0.75 + random() * 0.5)) + splitTip(end, angle, arms);
    if (embers > 0 && spark % SPARKS_PER_GLINT === 0) glints += glint(end);
    for (let ember = 1; ember <= embers; ember++) {
      const emberAngle = angle + (random() - 0.5) * 0.07;
      emberDots += dot(sparkAt(emberAngle, length + ember * (2.6 + random() * 1.6), shell), 0.62 - ember * 0.12);
    }
  }
  return { streaks, tips, emberDots, glints, reach, ink };
}

type DrawnShell = ReturnType<typeof drawShell> & { id: string };
const drawnKinds = new Map<Kind, readonly DrawnShell[]>();

function shellsOf(kind: Kind) {
  const drawn = drawnKinds.get(kind);
  if (drawn) return drawn;
  const random = seededRandom(KIND_NAMES.indexOf(kind) + 11);
  const shells = KINDS[kind].map((shell: Shell, index) => ({
    ...drawShell(shell, random),
    id: `firework-${kind}-${index}`,
  }));
  drawnKinds.set(kind, shells);
  return shells;
}

export type Firework = ReturnType<typeof showOfDay>['fireworks'][number];

export function showOfDay(day: number, hasRoomForAll: boolean) {
  const random = seededRandom(daySeed(day));
  const hues = shuffled(random, HUES);
  const kinds = shuffled(random, KIND_NAMES);
  const finaleKind = KIND_NAMES[day % KIND_NAMES.length];
  const otherKinds = kinds.filter((kind) => kind !== finaleKind);
  const silver = mixInk(random, SILVER);
  const sizes = shuffled(random, [
    { isFinale: true, size: between(random, 1.18, 1.36) },
    { isFinale: false, size: between(random, 0.76, 1) },
    { isFinale: false, size: between(random, 0.76, 1) },
  ]);
  const row = placeInRow(sizes);
  const wideOnly = [0, 1].map((gap) => ({
    isFinale: false,
    size: between(random, 0.72, 0.94),
    left: (row[gap].left + row[gap + 1].left) / 2,
  }));
  const [firstDelay, secondDelay] = shuffled(random, [0, between(random, 450, 800)]);
  const delays = [firstDelay, secondDelay];
  const finaleDelayMs = Math.round(between(random, 1400, 1750));

  const placed = [
    ...wideOnly.map((place, index) => ({ ...place, wideOnly: true, delayMs: between(random, 280, 620) + index * 520 })),
    ...row.map((place) => ({ ...place, wideOnly: false, delayMs: place.isFinale ? finaleDelayMs : delays.pop()! })),
  ];
  const fireworks = placed
    .toSorted((one, other) => Number(one.isFinale) - Number(other.isFinale))
    .map(({ isFinale, size, left, delayMs, wideOnly: isWideOnly }, index) => {
      const kind = isFinale ? finaleKind : otherKinds[index];
      const inks = {
        main: mixInk(random, hues[index]),
        accent: mixInk(random, hues[(index + 3) % hues.length]),
        silver,
      };
      const center = size * CENTER_PER_SIZE + between(random, 0, 7) - (kind === 'willow' ? WILLOW_RISES_BY : 0);
      return {
        kind,
        inks,
        left,
        top: Math.min(LOWEST_CENTER, center),
        size,
        delayMs: Math.round(delayMs),
        wideOnly: isWideOnly,
        tilt: Math.round(between(random, -1, 1) * (kind === 'saturn' ? LARGEST_RING_TILT : LARGEST_TILT)),
        mirrored: random() < 0.5,
      };
    })
    .filter((firework) => hasRoomForAll || !firework.wideOnly)
    .map((firework) => ({ ...firework, shells: shellsOf(firework.kind) }));
  return { fireworks, finale: fireworks.at(-1)! };
}

function placeInRow<T extends { size: number }>(fireworks: readonly T[]) {
  const total = fireworks.reduce((sum, { size }) => sum + size, 0);
  let taken = 0;
  return fireworks.map((firework) => {
    const left = EDGE_ROOM + ((taken + firework.size / 2) / total) * (100 - 2 * EDGE_ROOM);
    taken += firework.size;
    return { ...firework, left };
  });
}
