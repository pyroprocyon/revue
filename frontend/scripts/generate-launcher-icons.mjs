import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const publicDir = new URL('../public/', import.meta.url);
const mark = readFileSync(new URL('favicon.svg', publicDir), 'utf8');
const outputDir = new URL('icons/', publicDir);
mkdirSync(outputDir, { recursive: true });

function glassIcon({ size, extent, radius, tileInset = 0 }) {
  const markSide = 36 * extent;
  const markInset = (36 - markSide) / 2;
  const tileSide = 36 - 2 * tileInset;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 36 36">
    <defs>
      <linearGradient id="tile" x2="1" y2="1">
        <stop stop-color="#fff"/>
        <stop offset=".45" stop-color="#fbfcff"/>
        <stop offset="1" stop-color="#e9e9f7"/>
      </linearGradient>
      <linearGradient id="edge" x2="0" y2="1">
        <stop stop-color="#f9faff"/>
        <stop offset="1" stop-color="#cdd3e8"/>
      </linearGradient>
    </defs>
    <rect x="${tileInset}" y="${tileInset}" width="${tileSide}" height="${tileSide}"
      rx="${radius}" fill="url(#tile)" stroke="url(#edge)" stroke-width="${tileInset}"/>
    <g transform="translate(${markInset} ${markInset}) scale(${markSide / 32})">${mark}</g>
  </svg>`;
}

const tabIcon = glassIcon({ size: 32, extent: 5 / 6, radius: 10, tileInset: 1 });
writeFileSync(new URL('favicon-glass.svg', outputDir), tabIcon);
for (const size of [16, 32]) {
  const png = new Resvg(tabIcon, { fitTo: { mode: 'width', value: size } }).render().asPng();
  writeFileSync(new URL(`favicon-${size}.png`, outputDir), png);
}

// The maskable artwork fits inside the centered safe circle with a radius of 40% of the icon width.
const icons = [
  { name: 'apple-touch-icon', size: 180, extent: 0.98, radius: 0 },
  { name: 'revue-192', size: 192, extent: 0.98, radius: 7.75 },
  { name: 'revue-512', size: 512, extent: 0.98, radius: 7.75 },
  { name: 'revue-maskable-512', size: 512, extent: 0.88, radius: 0 },
];

for (const { name, ...frame } of icons) {
  const png = new Resvg(glassIcon(frame)).render().asPng();
  writeFileSync(new URL(`${name}.png`, outputDir), png);
}
