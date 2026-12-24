type Point = Readonly<{ x: number; y: number }>;

/** Each card of the heart is one stone, in the heart's units. */
export const STONE = { width: 15, height: 22, corner: 4.6 };

const girdle = octagon(STONE.width / 2, STONE.height / 2, 3.4);
const table = octagon(4.5, 7.8, 1.9);
export const TABLE_POINTS = pointsText(table);

function octagon(x: number, y: number, cut: number): Point[] {
  return [
    { x: -x + cut, y: -y },
    { x: x - cut, y: -y },
    { x, y: -y + cut },
    { x, y: y - cut },
    { x: x - cut, y },
    { x: -x + cut, y },
    { x: -x, y: y - cut },
    { x: -x, y: -y + cut },
  ];
}

function pointsText(points: readonly Point[]) {
  return points.map(({ x, y }) => `${x},${y}`).join(' ');
}

/** From -1 in the dark to 1 in full light, which comes from the upper left of the card. */
function lightOn(from: Point, to: Point, angle: number) {
  const x = (from.x + to.x) / STONE.width;
  const y = (from.y + to.y) / STONE.height;
  const turnedX = x * Math.cos(angle) - y * Math.sin(angle);
  const turnedY = x * Math.sin(angle) + y * Math.cos(angle);
  return -(turnedX * 0.5 + turnedY * 0.86) / Math.hypot(x, y);
}

/** The eight facets between the stone's edge and its flat top, for a stone turned by `degrees`. */
export function facets(degrees: number) {
  const angle = (degrees * Math.PI) / 180;
  return girdle.map((corner, index) => {
    const next = (index + 1) % girdle.length;
    return {
      points: pointsText([corner, girdle[next], table[next], table[index]]),
      light: lightOn(corner, girdle[next], angle),
    };
  });
}

/** Between the four `--gem` colors, from 0 for the darkest to 1 for the lightest. */
export function gemColor(lightness: number) {
  const place = Math.min(Math.max(lightness, 0), 1) * 3;
  const darker = Math.min(Math.floor(place), 2);
  const share = Math.round((place - darker) * 100);
  return `color-mix(in srgb, var(--gem-${darker + 2}) ${share}%, var(--gem-${darker + 1}))`;
}
