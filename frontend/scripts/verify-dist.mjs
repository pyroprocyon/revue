import { readFile, readdir } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { JSDOM } from 'jsdom';
import { APP_BUILD_META } from '../src/shared/http/appBuild.ts';

export const publicFiles = new Set([
  'favicon.ico',
  'favicon.svg',
  'manifest.json',
  'fonts/inter-LICENSE.txt',
  'icons/apple-touch-icon.png',
  'icons/favicon-16.png',
  'icons/favicon-32.png',
  'icons/favicon-glass.svg',
  'icons/revue-192.png',
  'icons/revue-512.png',
  'icons/revue-maskable-512.png',
  'icons/revue-share-2.png',
]);

async function inventory(dir) {
  const names = new Set();
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isDirectory()) continue;
    if (!entry.isFile()) throw new Error(`Unexpected file type: ${entry.name}`);
    names.add(relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'));
  }
  return names;
}

export async function verifyDist(dist, publicDir, manifest) {
  const publicInput = await inventory(publicDir);
  if (publicInput.symmetricDifference(publicFiles).size) throw new Error('Public asset inventory changed');

  const documents = ['index.html', 'card-browser.html'];
  await verifyEntryScript(dist, manifest['index.html'], 'index.html');
  await verifyEntryScript(dist, manifest['index.html'], 'card-browser.html');
  await verifySameBuild(dist, documents);
  const expected = new Set([...publicFiles, ...documents]);
  for (const { file, assets = [], css = [] } of Object.values(manifest)) {
    for (const name of [file, ...assets, ...css]) {
      if (!/^assets\/[^/]+\.(?:js|css|woff2|svg)$/.test(name)) throw new Error(`Unexpected Vite asset: ${name}`);
      expected.add(name);
    }
  }

  const output = await inventory(dist);
  for (const name of expected) {
    if (!output.has(name)) throw new Error(`Missing frontend output: ${name}`);
  }
  await Promise.all([...output.difference(expected)].map((name) => verifyCompressed(dist, expected, name)));
}

async function verifyEntryScript(dist, entry, name) {
  if (!entry?.isEntry || !/^assets\/[^/]+\.js$/.test(entry.file)) throw new Error('Missing Vite entry for index.html');
  const html = await readFile(join(dist, name), 'utf8');
  const origin = 'https://build.invalid';
  const expected = new URL(entry.file, origin).href;
  const routes =
    name === 'index.html' ? ['/', '/sets/published-test-set'] : ['/library/decks/1', '/library?shelf=saved&set=1'];
  for (const route of routes) {
    const { document } = new JSDOM(html, { url: new URL(route, origin).href }).window;
    const scripts = document.querySelectorAll('script[type="module"][src]');
    if (![...scripts].some((script) => script.src === expected))
      throw new Error(`${name} does not load its entry script from ${route}`);
  }
}

async function verifySameBuild(dist, documents) {
  const builds = await Promise.all(
    documents.map(async (name) => {
      const { document } = new JSDOM(await readFile(join(dist, name), 'utf8')).window;
      const tags = document.querySelectorAll(`meta[name="${APP_BUILD_META}"]`);
      if (tags.length !== 1 || !/^[0-9a-f]{16}$/.test(tags[0].content))
        throw new Error(`${name} does not name its build`);
      return tags[0].content;
    }),
  );
  if (new Set(builds).size !== 1) throw new Error('The app pages name different builds');
}

async function verifyCompressed(dist, expected, name) {
  const plain = name.replace(/\.(?:gz|br)$/, '');
  if (!expected.has(plain)) throw new Error(`Unexpected frontend output: ${name}`);
  const [encoded, original] = await Promise.all([readFile(join(dist, name)), readFile(join(dist, plain))]);
  const decompress = name.endsWith('.gz') ? gunzipSync : brotliDecompressSync;
  const { buffer: decoded, engine } = decompress(encoded, { info: true });
  if (engine.bytesWritten !== encoded.length) throw new Error(`Trailing bytes in compressed file: ${name}`);
  if (!decoded.equals(original)) throw new Error(`Compressed bytes differ: ${name}`);
}
