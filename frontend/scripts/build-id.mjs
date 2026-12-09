import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { APP_BUILD_META } from '../src/shared/http/appBuild.ts';

const MARKER = '<!-- build-id -->';
const PAGES = ['index.html', 'card-browser.html'];

export async function writeBuildId(dist) {
  if (!(await readFile(join(dist, PAGES[0]), 'utf8')).includes(MARKER)) return undefined;
  const hash = createHash('sha256');
  const assets = (await readdir(join(dist, 'assets'))).sort((a, b) => a.localeCompare(b, 'en'));
  for (const name of assets) hash.update(`${name}\n`);
  const pages = await Promise.all(PAGES.map((name) => readFile(join(dist, name), 'utf8')));
  for (const [index, page] of pages.entries()) {
    if (page.split(MARKER).length !== 2) throw new Error(`Expected one build ID marker in ${PAGES[index]}`);
    hash.update(page);
  }
  const id = hash.digest('hex').slice(0, 16);
  const meta = `<meta name="${APP_BUILD_META}" content="${id}" />`;
  await Promise.all(PAGES.map((name, index) => writeFile(join(dist, name), pages[index].replace(MARKER, meta))));
  return id;
}
