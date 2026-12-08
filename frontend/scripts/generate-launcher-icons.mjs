import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';

const publicDir = new URL('../public/', import.meta.url);
const mark = readFileSync(new URL('favicon.svg', publicDir), 'utf8');
const outputDir = new URL('icons/', publicDir);
const faviconSizes = [16, 32];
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

function renderPng(svg, size) {
  return new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
}

function legacyFavicon(svg) {
  const headerLength = 6;
  const entryLength = 16;
  const directory = Buffer.alloc(headerLength + faviconSizes.length * entryLength);
  // In an ICO directory, type 1 means icon and each entry points to its encoded image.
  directory.writeUInt16LE(1, 2);
  directory.writeUInt16LE(faviconSizes.length, 4);
  const images = [];
  let imageOffset = directory.length;
  for (const [index, size] of faviconSizes.entries()) {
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

const tabIcon = glassIcon({ size: 32, extent: 5 / 6, radius: 10, tileInset: 1 });
writeFileSync(new URL('favicon-glass.svg', outputDir), tabIcon);
for (const size of faviconSizes) {
  writeFileSync(new URL(`favicon-${size}.png`, outputDir), renderPng(tabIcon, size));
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

const share = { width: 1200, height: 630, tile: 336, background: '#faf9f6' };
const shareImage = `<svg xmlns="http://www.w3.org/2000/svg" width="${share.width}" height="${share.height}">
  <rect width="100%" height="100%" fill="${share.background}"/>
  <g transform="translate(${(share.width - share.tile) / 2} ${(share.height - share.tile) / 2})">
    ${glassIcon({ size: share.tile, extent: 0.98, radius: 7.75 })}
  </g>
</svg>`;
writeFileSync(new URL('revue-share.png', outputDir), new Resvg(shareImage).render().asPng());
