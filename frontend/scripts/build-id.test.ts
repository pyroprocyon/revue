import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { writeBuildId } from './build-id.mjs';

let dist: string;
const page = (body: string) => `<head><!-- build-id --></head><body>${body}</body>`;

async function build(asset: string, pages = { index: page('home'), cardBrowser: page('cards') }) {
  await rm(dist, { recursive: true, force: true });
  await mkdir(join(dist, 'assets'), { recursive: true });
  await writeFile(join(dist, 'assets', asset), '');
  await writeFile(join(dist, 'index.html'), pages.index);
  await writeFile(join(dist, 'card-browser.html'), pages.cardBrowser);
  return writeBuildId(dist);
}

beforeEach(async () => {
  dist = join(await mkdtemp(join(tmpdir(), 'revue-build-id-')), 'dist');
});

afterEach(async () => {
  await rm(join(dist, '..'), { recursive: true, force: true });
});

it('names the same build in both app pages', async () => {
  const id = await build('main-12345678.js');

  expect(id).toMatch(/^[0-9a-f]{16}$/);
  for (const name of ['index.html', 'card-browser.html']) {
    expect(await readFile(join(dist, name), 'utf8')).toContain(`<meta name="revue-build" content="${id}" />`);
  }
});

it('keeps the build ID for the same files and changes it when any asset or page changes', async () => {
  const first = await build('main-12345678.js');

  expect(await build('main-12345678.js')).toBe(first);
  expect(await build('main-87654321.js')).not.toBe(first);
  expect(await build('main-12345678.js', { index: page('home v2'), cardBrowser: page('cards') })).not.toBe(first);
});

it('rejects a card browser page without the build marker', async () => {
  await expect(build('main-12345678.js', { index: page('home'), cardBrowser: '<head></head>' })).rejects.toThrow(
    'Expected one build ID marker in card-browser.html',
  );
});
