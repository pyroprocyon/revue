import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { watchKeyboardDismissal } from './keyboardDismissal';

const SCREEN_HEIGHT = 763;
const KEYBOARD_OPEN = { height: 438, offsetTop: 0, pageTop: 400 };

type ViewportState = { height: number; offsetTop: number; pageTop: number; scale?: number };
let stopWatching: (() => void) | undefined;

function watchFakeViewport() {
  const viewport = Object.assign(new EventTarget(), { height: SCREEN_HEIGHT, offsetTop: 0, pageTop: 0, scale: 1 });
  Object.defineProperty(window, 'visualViewport', { configurable: true, value: viewport });
  stopWatching = watchKeyboardDismissal();
  return (state: ViewportState) => {
    Object.assign(viewport, { scale: 1 }, state);
    viewport.dispatchEvent(new Event('resize'));
  };
}

function textField() {
  const field = document.createElement('textarea');
  document.body.append(field);
  return field;
}

function openKeyboard(resize: (state: ViewportState) => void) {
  const field = textField();
  field.focus();
  resize(KEYBOARD_OPEN);
  return field;
}

let scrollTo: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  vi.useFakeTimers();
  Object.defineProperty(window, 'innerHeight', { configurable: true, value: SCREEN_HEIGHT });
  scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});

afterEach(() => {
  stopWatching?.();
  (document.activeElement as HTMLElement | null)?.blur();
  vi.runAllTimers();
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

it('scrolls one pixel and back at the visible position when the closed keyboard leaves the layout viewport behind', () => {
  const resize = watchFakeViewport();
  openKeyboard(resize).blur();
  resize({ height: 700, offsetTop: -120, pageTop: 220 });
  vi.advanceTimersByTime(100);
  resize({ height: SCREEN_HEIGHT, offsetTop: -180, pageTop: 220 });
  vi.advanceTimersByTime(149);
  expect(scrollTo).not.toHaveBeenCalled();

  vi.advanceTimersByTime(1);

  expect(scrollTo.mock.calls).toEqual([
    [{ left: 0, top: 219, behavior: 'instant' }],
    [{ left: 0, top: 220, behavior: 'instant' }],
  ]);
});

it('nudges downward at the top of the page', () => {
  const resize = watchFakeViewport();
  openKeyboard(resize).blur();
  resize({ height: SCREEN_HEIGHT - 24, offsetTop: 24, pageTop: 0 });
  vi.runAllTimers();

  expect(scrollTo.mock.calls).toEqual([
    [{ left: 0, top: 1, behavior: 'instant' }],
    [{ left: 0, top: 0, behavior: 'instant' }],
  ]);
});

it('realigns after the keyboard hides even when iOS keeps reporting the shrunken viewport', () => {
  const resize = watchFakeViewport();
  openKeyboard(resize).blur();
  resize(KEYBOARD_OPEN);
  vi.advanceTimersByTime(499);
  expect(scrollTo).not.toHaveBeenCalled();

  vi.advanceTimersByTime(1);

  expect(scrollTo.mock.calls).toEqual([
    [{ left: 0, top: 399, behavior: 'instant' }],
    [{ left: 0, top: 400, behavior: 'instant' }],
  ]);
});

it('realigns again when the keyboard reopens before the viewport reports its full height', () => {
  const resize = watchFakeViewport();
  const field = openKeyboard(resize);
  field.blur();
  vi.runAllTimers();
  expect(scrollTo).toHaveBeenCalledTimes(2);
  scrollTo.mockClear();

  field.focus();
  field.blur();
  vi.runAllTimers();
  expect(scrollTo.mock.calls).toEqual([
    [{ left: 0, top: 399, behavior: 'instant' }],
    [{ left: 0, top: 400, behavior: 'instant' }],
  ]);
});

it.each([
  ['a search updates the current page', '/library/decks/1?q=first', '/library/decks/1?q=second'],
  ['Account starts to wait for an email code', '/account', '/account#recovery-email'],
])('keeps the visible position when %s', (_, before, after) => {
  const originalUrl = window.location.href;
  try {
    window.history.replaceState(null, '', before);
    const resize = watchFakeViewport();
    const field = openKeyboard(resize);
    window.history.replaceState(null, '', after);
    field.blur();
    vi.runAllTimers();

    expect(scrollTo.mock.calls).toEqual([
      [{ left: 0, top: 399, behavior: 'instant' }],
      [{ left: 0, top: 400, behavior: 'instant' }],
    ]);
  } finally {
    window.history.replaceState(null, '', originalUrl);
  }
});

it('leaves the page alone while focus moves to another text field', () => {
  const resize = watchFakeViewport();
  openKeyboard(resize);
  textField().focus();
  vi.runAllTimers();

  expect(scrollTo).not.toHaveBeenCalled();
});

it('leaves the page alone when the viewport recovers or no keyboard was open', () => {
  const resize = watchFakeViewport();
  resize({ height: SCREEN_HEIGHT, offsetTop: 90, pageTop: 300, scale: 2 });
  openKeyboard(resize).blur();
  resize({ height: SCREEN_HEIGHT, offsetTop: 0, pageTop: 400 });
  vi.runAllTimers();
  resize({ height: SCREEN_HEIGHT, offsetTop: 0, pageTop: 400 });
  vi.runAllTimers();

  expect(scrollTo).not.toHaveBeenCalled();
});

it('leaves a pinch-zoomed page alone after the keyboard closes', () => {
  const resize = watchFakeViewport();
  openKeyboard(resize).blur();
  resize({ height: SCREEN_HEIGHT / 2, offsetTop: 150, pageTop: 550, scale: 2 });
  vi.runAllTimers();

  expect(scrollTo).not.toHaveBeenCalled();
});
