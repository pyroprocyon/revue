import { useLayoutEffect, type RefObject } from 'react';

/** Everything that goes on to the next step. Back and Skip always work. */
const GOES_ON = '.story-actions > *, .story-question-tap, .story-turning-ace';
/** Light, hearts, bars and a badge that play on after the cards and the words have landed. */
const DECORATION =
  '.ace-card-light, .story-earth, .story-rays, .story-ring, .story-love, .story-cast-backdrop, .story-paces > *, .story-plus';
/** The movements slow down at the end, so by this share a card or a line of words has almost landed. */
const LOOKS_LANDED_FROM = 0.6;
const FIRST_CHECK_AFTER_MS = 100;
const WAITS_AT_MOST_MS = 1500;
/** The last card of "See them all" is dealt 1.2 seconds after the press, and the next step then starts. */
const NEXT_STEP_WITHIN_MS = 2000;

function opensAnotherTab(event: Event) {
  return event instanceof MouseEvent && (event.ctrlKey || event.metaKey || event.shiftKey);
}

function timeUntilLanded(story: HTMLElement) {
  const times = story.getAnimations({ subtree: true }).map((animation) => {
    const { effect } = animation;
    const target = effect instanceof KeyframeEffect ? effect.target : null;
    // Pointer movement and the dimmed button run transitions, so those don't count.
    if (!effect || !target || animation instanceof CSSTransition || target.matches(DECORATION)) return 0;
    const { delay = 0, activeDuration = 0 } = effect.getComputedTiming();
    if (!Number.isFinite(Number(activeDuration))) return 0;
    return delay + Number(activeDuration) * LOOKS_LANDED_FROM - Number(animation.currentTime ?? 0);
  });
  return Math.max(0, ...times);
}

/**
 * The buttons come on just before the cards and the words of a screen have landed, so nobody presses past them. It
 * works on the page itself, because drawing the screen again in the middle of an animation would make it stutter.
 */
export function useWaitForAnimations(storyRef: RefObject<HTMLElement | null>, step: string) {
  useLayoutEffect(() => {
    const story = storyRef.current;
    if (!story || typeof story.getAnimations !== 'function') return;
    const startedAt = performance.now();
    let waiting = false;
    let pressed = false;
    let timer = 0;

    const setWaiting = (value: boolean) => {
      waiting = value;
      pressed &&= value;
      for (const button of story.querySelectorAll('.story-actions > *')) {
        for (const name of ['aria-disabled', 'aria-busy']) {
          if (waiting) button.setAttribute(name, 'true');
          else button.removeAttribute(name);
        }
      }
    };
    const check = () => {
      const left = Math.min(timeUntilLanded(story), startedAt + WAITS_AT_MOST_MS - performance.now());
      if (left > 0) timer = window.setTimeout(check, left);
      else setWaiting(false);
    };
    const hold = (event: Event) => {
      const goesOn = event.target instanceof Element && event.target.closest(GOES_ON);
      if (!goesOn) {
        // A touch on the hand or the slider stops the dealing. Elsewhere, a second press does no harm.
        if (pressed && event.type === 'pointerdown') {
          clearTimeout(timer);
          setWaiting(false);
        }
        return;
      }
      if (waiting) {
        event.preventDefault();
        event.stopPropagation();
      } else if (event.type === 'click' && goesOn.matches('.story-actions > *') && !opensAnotherTab(event)) {
        pressed = true;
        setWaiting(true);
        timer = window.setTimeout(() => setWaiting(false), NEXT_STEP_WITHIN_MS);
      }
    };

    setWaiting(true);
    timer = window.setTimeout(check, FIRST_CHECK_AFTER_MS);
    const listeners = new AbortController();
    for (const type of ['click', 'pointerdown'])
      story.addEventListener(type, hold, { capture: true, signal: listeners.signal });
    return () => {
      clearTimeout(timer);
      listeners.abort();
      setWaiting(false);
    };
  }, [storyRef, step]);
}
