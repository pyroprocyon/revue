import { useEffect, useEffectEvent, useState, type RefObject } from 'react';
import { prefersReducedMotion } from '../../../shared/ui/motion';

/** A card turns over for up to 340 ms without an animation that the browser can list. */
const RESTS_AFTER_INPUT_MS = 400;
const RESTS_AFTER_MOTION_MS = 100;
const LOOKS_AGAIN_AFTER_MS = 100;
const LONG_REST_MS = 1500;
const DRAWN_FOR_MS = 250;
const FRAMES_AFTER_DRAWING = 4;
const MOVES_AGAIN = ['pointermove', 'pointerdown', 'click', 'keydown', 'wheel', 'scroll'] as const;

export type RestLength = 'none' | 'short' | 'long';

type Rest = Readonly<{ on: unknown; length: RestLength }>;

/**
 * On a first visit, Chromium builds a graphics program for each new kind of drawing, and the page stands still
 * meanwhile. What comes later can be drawn unseen at rest, when nothing moves on the screen and the visitor does
 * nothing, so nobody sees the page stand still. `screen` is what the visitor looks at; a new one starts a new rest.
 */
export function useRest(area: RefObject<HTMLElement | null>, screen: unknown, isAsked: boolean) {
  const [rest, setRest] = useState<Rest>({ on: screen, length: 'none' });
  useEffect(() => {
    if (!isAsked || !canAnimate() || prefersReducedMotion() || isSafari()) return;
    let restsFrom = performance.now() + RESTS_AFTER_INPUT_MS;
    const setLength = (length: RestLength) =>
      setRest((before) => (before.on === screen && before.length === length ? before : { on: screen, length }));
    const waitAfterInput = () => {
      restsFrom = performance.now() + RESTS_AFTER_INPUT_MS;
      setLength('none');
    };
    const timer = setInterval(() => {
      const now = performance.now();
      if (isMoving(area.current)) restsFrom = Math.max(restsFrom, now + RESTS_AFTER_MOTION_MS);
      if (now < restsFrom) setLength('none');
      else setLength(now < restsFrom + LONG_REST_MS ? 'short' : 'long');
    }, LOOKS_AGAIN_AFTER_MS);
    const listeners = new AbortController();
    // Capturing also catches a scroll inside the card, which doesn't bubble.
    const options = { capture: true, signal: listeners.signal };
    for (const type of MOVES_AGAIN) window.addEventListener(type, waitAfterInput, options);
    return () => {
      clearInterval(timer);
      listeners.abort();
      setLength('none');
    };
  }, [area, screen, isAsked]);
  // A new screen is drawn once before this effect runs again.
  return isAsked && rest.on === screen ? rest.length : 'none';
}

/** Waits a few frames. None comes while the browser builds a program, so by then what shows now has been drawn. */
export function onceDrawn(done: () => void) {
  let frame = 0;
  const waitForFrames = (left: number) => {
    if (left === 0) done();
    else frame = requestAnimationFrame(() => waitForFrames(left - 1));
  };
  waitForFrames(FRAMES_AFTER_DRAWING);
  return () => cancelAnimationFrame(frame);
}

/** Calls back once `shown` has been on the screen long enough to be drawn. */
export function useDrawn<T extends string>(shown: T | undefined, onDrawn: (shown: T) => void) {
  const finish = useEffectEvent(onDrawn);
  useEffect(() => {
    if (!shown) return;
    let stopWaiting: (() => void) | undefined;
    const timer = setTimeout(() => {
      stopWaiting = onceDrawn(() => finish(shown));
    }, DRAWN_FOR_MS);
    return () => {
      clearTimeout(timer);
      stopWaiting?.();
    };
  }, [shown]);
}

function isMoving(area: HTMLElement | null) {
  if (!area || typeof area.getAnimations !== 'function') return false;
  return area
    .getAnimations({ subtree: true })
    .some(
      ({ playState, effect }) =>
        playState === 'running' && Number.isFinite(effect?.getComputedTiming().endTime) && !isUnseen(effect),
    );
}

const isUnseen = (effect: AnimationEffect | null) =>
  effect !== null && 'target' in effect && effect.target instanceof Element && effect.target.closest('.drawn-ahead');

const canAnimate = () => typeof Element.prototype.animate === 'function';

/** Safari doesn't draw with Skia, whose programs cause the freeze, so drawing ahead would only cost an iPhone battery. */
function isSafari() {
  return typeof CSS !== 'undefined' && CSS.supports?.('hanging-punctuation', 'first');
}
