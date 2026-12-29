import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchReturnToApp } from './appReturn';

const [SETTINGS] = /(?<=<meta name="viewport" content=")[^"]+/.exec(readFileSync('index.html', 'utf8')) ?? [''];
const CHANGED_SETTINGS = 'width=device-width, initial-scale=1.0, viewport-fit=cover';

let viewportTag: HTMLMetaElement;
let stopWatching: (() => void) | undefined;

function openApp({ standalone }: { standalone?: boolean }) {
  Object.defineProperty(navigator, 'standalone', { configurable: true, value: standalone });
  stopWatching = watchReturnToApp();
}

function switchApps(visibility: DocumentVisibilityState) {
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(visibility);
  document.dispatchEvent(new Event('visibilitychange'));
}

function settingsWritten() {
  const { calls } = vi.spyOn(viewportTag, 'content', 'set').mock;
  vi.runAllTimers();
  return calls.map(([settings]) => settings);
}

beforeEach(() => {
  vi.useFakeTimers();
  viewportTag = document.createElement('meta');
  viewportTag.name = 'viewport';
  viewportTag.content = SETTINGS;
  document.head.append(viewportTag);
});

afterEach(() => {
  stopWatching?.();
  viewportTag.remove();
  document.body.replaceChildren();
  Reflect.deleteProperty(navigator, 'standalone');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('changes settings that the real page has', () => {
  expect(SETTINGS).toContain('minimum-scale=1.0');
  expect(SETTINGS).toContain('interactive-widget=resizes-content');
});

it('has the page measured again after the learner comes back, twice in case the return is slow', () => {
  openApp({ standalone: true });
  vi.runAllTimers();
  switchApps('hidden');
  switchApps('visible');

  vi.advanceTimersByTime(499);
  expect(viewportTag.content).toBe(SETTINGS);
  vi.advanceTimersByTime(1);
  expect(viewportTag.content).toBe(CHANGED_SETTINGS);
  vi.advanceTimersToNextFrame();
  expect(viewportTag.content).toBe(CHANGED_SETTINGS);
  vi.advanceTimersToNextFrame();
  expect(viewportTag.content).toBe(SETTINGS);

  expect(settingsWritten()).toEqual([CHANGED_SETTINGS, SETTINGS]);
});

it('has a page measured that loaded as the learner came back', () => {
  openApp({ standalone: true });

  expect(settingsWritten()).toEqual([CHANGED_SETTINGS, SETTINGS, CHANGED_SETTINGS, SETTINGS]);
});

it('waits until the learner is back for good', () => {
  openApp({ standalone: true });
  switchApps('hidden');

  expect(settingsWritten()).toEqual([]);
});

it('leaves the page alone while the learner is typing', () => {
  openApp({ standalone: true });
  const field = document.createElement('textarea');
  document.body.append(field);
  field.focus();

  expect(settingsWritten()).toEqual([]);
});

it.each([undefined, false])('leaves a browser tab alone, where standalone is %s', (standalone) => {
  openApp({ standalone });

  expect(settingsWritten()).toEqual([]);
});
