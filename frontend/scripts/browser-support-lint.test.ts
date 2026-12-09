import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

type Browsers = Record<string, string>;

const OXLINT = resolve(import.meta.dirname, '../node_modules/.bin/oxlint');
const RULE = resolve(import.meta.dirname, 'browser-support-lint.mjs');
const VITE_DEFAULT_BROWSERS = { chrome: '111', edge: '111', firefox: '114', safari: '16.4', safari_ios: '16.4' };
const EVERY_BROWSER_MISSING = 'Chrome 111, Edge 111, Firefox 114, Safari 16.4, Safari on iOS 16.4';

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'revue-browser-support-'));
});

afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});

async function runOxlint(source: string, browsers?: Browsers) {
  const config = join(root, 'oxlintrc.json');
  const sample = join(root, 'sample.tsx');
  const rule = browsers ? ['error', { browsers }] : 'error';
  await writeFile(
    config,
    JSON.stringify({
      plugins: [],
      categories: { correctness: 'off' },
      jsPlugins: [RULE],
      rules: { 'revue/browser-support': rule },
    }),
  );
  await writeFile(sample, source);
  return spawnSync(OXLINT, ['-c', config, '--format', 'json', sample], { encoding: 'utf8' });
}

async function lint(source: string, browsers?: Browsers): Promise<string[]> {
  const result = await runOxlint(source, browsers);
  expect(result.stderr).toBe('');
  const report = JSON.parse(result.stdout) as { diagnostics: { message: string }[] };
  return report.diagnostics.map((diagnostic) => diagnostic.message);
}

// Some tests start oxlint four times. On a loaded local machine the slowest took 4.2 s against Vitest's 5 s default,
// and CI ran PasteCards.test.tsx about 8.5 times slower than a local run on December 7, 2026.
const oxlintRunsTimeoutMs = 30_000;

describe('browser-support lint rule', { timeout: oxlintRunsTimeoutMs }, () => {
  it('reports the API that failed reads below Safari 17.4, and passes it at the supported browsers', async () => {
    const source = 'export const either = (signal: AbortSignal) => AbortSignal.any([signal]);';

    expect(await lint(source, VITE_DEFAULT_BROWSERS)).toEqual([
      `AbortSignal.any isn't fully supported in ${EVERY_BROWSER_MISSING}.`,
    ]);
    expect(await lint(source, { safari: '17.3' })).toEqual(["AbortSignal.any isn't fully supported in Safari 17.3."]);
    expect(await lint(source, { safari: '17.4' })).toEqual([]);
    expect(await lint(source)).toEqual([]);
  });

  it('reports a popover where browsers lack it or where an outside tap needs a page listener to close it', async () => {
    const source = 'export const Menu = () => <nav popover="auto" />;';

    expect(await lint(source, VITE_DEFAULT_BROWSERS)).toEqual([
      `The popover attribute isn't fully supported in ${EVERY_BROWSER_MISSING}.`,
    ]);
    expect(await lint(source, { safari_ios: '17.4' })).toEqual([
      "The popover attribute isn't fully supported in Safari on iOS 17.4.",
    ]);
    expect(await lint(source, { safari_ios: '18' })).toEqual([
      "The popover attribute isn't fully supported in Safari on iOS 18.",
    ]);
    expect(await lint(source, { safari_ios: '18.3' })).toEqual([]);
  });

  it('reports attribute values and elements the browsers lack, but not components', async () => {
    const source =
      'export const Panel = () => <><Sheet popover="hint" /><p popover="hint" /><div popover={"hint"} /><search /><dialog closedby="any" /></>;';

    expect(await lint(source, { safari: '16.4' })).toEqual([
      "The popover attribute isn't fully supported in Safari 16.4.",
      `popover="hint" isn't fully supported in Safari 16.4.`,
      "The popover attribute isn't fully supported in Safari 16.4.",
      `popover="hint" isn't fully supported in Safari 16.4.`,
      "<search> isn't fully supported in Safari 16.4.",
      "The closedby attribute isn't fully supported in Safari 16.4.",
    ]);
  });

  it('reports JavaScript built-ins, constructors and global functions the browsers lack', async () => {
    const source = [
      'export const halves = new Float16Array(2);',
      'export const answer = Promise.try(() => 1);',
      'requestIdleCallback(() => {});',
      'export const watcher = new CloseWatcher();',
      'export const copy = Float16Array.from([1]);',
    ].join('\n');

    expect(await lint(source, { safari: '17.4' })).toEqual([
      "Float16Array isn't fully supported in Safari 17.4.",
      "Promise.try isn't fully supported in Safari 17.4.",
      "requestIdleCallback isn't fully supported in Safari 17.4.",
      "CloseWatcher isn't fully supported in Safari 17.4.",
      "Float16Array isn't fully supported in Safari 17.4.",
    ]);
  });

  it('sees globals behind type casts, instanceof and extends', async () => {
    const source = [
      'export const share = (navigator as Navigator).share;',
      'export const isHalves = (value: unknown) => value instanceof Float16Array;',
      'export class Halves extends Float16Array {}',
      'export const shareNow = navigator!.share;',
      'export const shareAgain = (navigator satisfies Navigator).share;',
      'export const Later = class extends Float16Array {};',
    ].join('\n');

    expect(await lint(source, { safari: '17.4' })).toEqual([
      "Float16Array isn't fully supported in Safari 17.4.",
      "Float16Array isn't fully supported in Safari 17.4.",
      "Float16Array isn't fully supported in Safari 17.4.",
    ]);
    expect(await lint(source, { chrome: '116' })).toEqual([
      "navigator.share isn't fully supported in Chrome 116.",
      "Float16Array isn't fully supported in Chrome 116.",
      "Float16Array isn't fully supported in Chrome 116.",
      "navigator.share isn't fully supported in Chrome 116.",
      "navigator.share isn't fully supported in Chrome 116.",
      "Float16Array isn't fully supported in Chrome 116.",
    ]);
  });

  it('counts partial, flagged, preview-only and later removed support as missing', async () => {
    const source = [
      'export const timeout = AbortSignal.timeout(1);',
      'void navigator.share({});',
      "export const legacy = new MutationEvent('change');",
      'export const isSession = (value: unknown) => value instanceof AudioSession;',
      'export const listener = new SpeechRecognition();',
      "export const item = new ClipboardItem({ 'text/plain': 'x' });",
    ].join('\n');

    expect(await lint(source, { chrome: '116', firefox: '128' })).toEqual([
      "AbortSignal.timeout isn't fully supported in Chrome 116.",
      "navigator.share isn't fully supported in Chrome 116, Firefox 128.",
      "MutationEvent isn't fully supported in Chrome 116, Firefox 128.",
      "AudioSession isn't fully supported in Chrome 116, Firefox 128.",
      "SpeechRecognition isn't fully supported in Chrome 116, Firefox 128.",
      "ClipboardItem isn't fully supported in Chrome 116.",
    ]);
    expect(await lint("export const notice = () => new Notification('x');", { safari_ios: '17.4' })).toEqual([
      "Notification isn't fully supported in Safari on iOS 17.4.",
    ]);
  });

  it('allows a feature check but reports the use it guards', async () => {
    const source = [
      "if (typeof navigator.share === 'function') void navigator.share({});",
      'export const cannotShare = !navigator.share;',
      'if (navigator.share) void 0;',
      'export const shareLabel = navigator.share ? 1 : 0;',
      'export const shareFirst = navigator.share && 1;',
    ].join('\n');

    expect(await lint(source, { chrome: '116' })).toEqual(["navigator.share isn't fully supported in Chrome 116."]);
  });

  it('ignores a local name that matches a global', async () => {
    const source = 'const AbortSignal = { any: () => undefined };\nexport const either = AbortSignal.any();';

    expect(await lint(source, VITE_DEFAULT_BROWSERS)).toEqual([]);
  });

  it('ignores keyboard hints that other browsers skip', async () => {
    const source = 'export const Field = () => <input autoCapitalize="none" autoCorrect="off" />;';

    expect(await lint(source, { chrome: '116', safari: '17.4' })).toEqual([]);
  });

  it.each([
    [{ ios: '16.0' }, 'MDN has no browser named "ios"'],
    [{ safari: '17.4a' }, 'Can\'t compare browser version "17.4a"'],
    [{ safari: '' }, 'Can\'t compare browser version ""'],
  ])('fails instead of skipping a browser for the list %j', async (browsers, error) => {
    const result = await runOxlint('export const either = AbortSignal.any([]);', browsers);

    const report = JSON.parse(result.stdout) as { diagnostics: { message: string }[] };
    expect(result.status).not.toBe(0);
    expect(report.diagnostics.map((diagnostic) => diagnostic.message).join('\n')).toContain(error);
  });
});
