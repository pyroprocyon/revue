import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import jpeg from 'jpeg-js';

const publicDir = new URL('../public/', import.meta.url);
const mark = readFileSync(new URL('favicon.svg', publicDir), 'utf8');
const outputDir = new URL('icons/', publicDir);
const legacyFaviconSizes = [16, 32];
// As JPEG, the two pictures take 149 KB instead of 587 KB as PNG (December 28, 2026).
const SHARE_PICTURE_QUALITY = 86;
rmSync(outputDir, { recursive: true, force: true });
mkdirSync(outputDir, { recursive: true });

const tile = JSON.parse(readFileSync(new URL('brand-tile.json', import.meta.url), 'utf8'));
const viewBoxSide = 36;
const ringWidth = viewBoxSide / 40;
const cornerSteps = 24;

// CSS corner-shape: squircle draws each corner as the superellipse |x|^4 + |y|^4 = 1.
function squirclePath(origin, side) {
  const radius = side * tile.cornerRadius;
  const near = origin + radius;
  const far = origin + side - radius;
  const corners = [
    { x: far, y: far, toward: [1, 1] },
    { x: near, y: far, toward: [-1, 1] },
    { x: near, y: near, toward: [-1, -1] },
    { x: far, y: near, toward: [1, -1] },
  ];
  const points = corners.flatMap(({ x, y, toward: [dx, dy] }, corner) =>
    Array.from({ length: cornerSteps + 1 }, (_, step) => {
      const startsOnVerticalSide = corner % 2 === 0;
      const angle = ((startsOnVerticalSide ? step : cornerSteps - step) / cornerSteps) * (Math.PI / 2);
      return [x + dx * radius * Math.sqrt(Math.cos(angle)), y + dy * radius * Math.sqrt(Math.sin(angle))];
    }),
  );
  return `M${points.map((point) => point.map((value) => value.toFixed(3)).join(' ')).join(' L')} Z`;
}

function cssGradientLine(origin, side) {
  const angle = (tile.gradientAngle * Math.PI) / 180;
  const [dx, dy] = [Math.sin(angle), -Math.cos(angle)];
  const halfLength = (side * (Math.abs(dx) + Math.abs(dy))) / 2;
  const center = origin + side / 2;
  const end = (sign) => [center + sign * dx * halfLength, center + sign * dy * halfLength];
  const [[x1, y1], [x2, y2]] = [end(-1), end(1)];
  return `x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" gradientUnits="userSpaceOnUse"`;
}

function glassIcon({ size, extent, rounded }) {
  const markSide = viewBoxSide * extent;
  const markInset = (viewBoxSide - markSide) / 2;
  const stops = tile.gradientStops.map(({ offset, color }) => `<stop offset="${offset}" stop-color="${color}"/>`);
  const ringInset = ringWidth / 2;
  const ring = rounded
    ? `<path d="${squirclePath(ringInset, viewBoxSide - 2 * ringInset)}" fill="none"
      stroke="${tile.ring.color}" stroke-opacity="${tile.ring.opacity}" stroke-width="${ringWidth}"/>`
    : '';
  const outline = rounded ? squirclePath(0, viewBoxSide) : `M0 0 h${viewBoxSide} v${viewBoxSide} h-${viewBoxSide} Z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${viewBoxSide} ${viewBoxSide}">
    <defs>
      <linearGradient id="tile" ${cssGradientLine(0, viewBoxSide)}>${stops.join('')}</linearGradient>
    </defs>
    <path d="${outline}" fill="url(#tile)"/>
    ${ring}
    <g transform="translate(${markInset} ${markInset}) scale(${markSide / 32})">${mark}</g>
  </svg>`;
}

function renderPng(svg, size) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
}

function legacyFavicon(svg) {
  const headerLength = 6;
  const entryLength = 16;
  const directory = Buffer.alloc(headerLength + legacyFaviconSizes.length * entryLength);
  // In an ICO directory, type 1 means icon and each entry points to its encoded image.
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(legacyFaviconSizes.length, 4);
  const images = [];
  let imageOffset = directory.length;
  for (const [index, size] of legacyFaviconSizes.entries()) {
    const png = renderPng(svg, size);
    const entry = headerLength + index * entryLength;
    directory[entry] = size;
    directory[entry + 1] = size;
    directory.writeUInt16LE(1, entry + 4);
    directory.writeUInt16LE(32, entry + 6);
    directory.writeUInt32LE(png.length, entry + 8);
    directory.writeUInt32LE(imageOffset, entry + 12);
    images.push(png);
    imageOffset += png.length;
  }
  return Buffer.concat([directory, ...images]);
}

writeFileSync(new URL('favicon.ico', publicDir), legacyFavicon(mark));

writeFileSync(new URL('favicon-32.png', outputDir), renderPng(mark, 32));

// The maskable artwork fits inside the centered safe circle with a radius of 40% of the icon width.
const icons = [
  { name: 'apple-touch-icon', size: 180, extent: 0.98, rounded: false },
  { name: 'revue-192', size: 192, extent: 0.98, rounded: true },
  { name: 'revue-512', size: 512, extent: 0.98, rounded: true },
  { name: 'revue-maskable-512', size: 512, extent: 0.88, rounded: false },
];

for (const { name, ...frame } of icons) {
  const png = new Resvg(glassIcon(frame)).render().asPng();
  writeFileSync(new URL(`${name}.png`, outputDir), png);
}

function replaceRequired(text, search, replacement) {
  if (!text.includes(search) || !replacement) throw new Error(`Cannot replace ${search} with ${replacement}`);
  return text.replace(search, replacement);
}

const theme = readFileSync(new URL('../src/theme.css', import.meta.url), 'utf8');
const markOnDark = ['indigo-start', 'indigo-end', 'coral-start', 'coral-end'].reduce((svg, name) => {
  const [light, dark] = Array.from(
    theme.matchAll(new RegExp(`--logo-${name}: (#[0-9a-f]{6});`, 'g')),
    ([, color]) => color,
  );
  return replaceRequired(svg, light, dark);
}, mark);
const stage = readFileSync(new URL('share-stage.svg', import.meta.url), 'utf8');

function sharePicture(name) {
  const picture = readFileSync(new URL(name, import.meta.url), 'utf8');
  const svg = replaceRequired(replaceRequired(picture, '<!-- stage -->', stage), '<!-- mark -->', markOnDark);
  const { pixels: data, width, height } = new Resvg(svg).render();
  return jpeg.encode({ data, width, height }, SHARE_PICTURE_QUALITY).data;
}

// The words are outlines of Inter, because resvg can't read the WOFF2 font that the app ships.
// Chat apps keep a picture by its address, so a new design needs a new number here and wherever the address appears.
writeFileSync(new URL('revue-share-4.jpg', outputDir), sharePicture('share-picture.svg'));
writeFileSync(new URL('revue-share-how-it-works-1.jpg', outputDir), sharePicture('share-picture-how-it-works.svg'));
