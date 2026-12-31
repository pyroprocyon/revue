import { useEffect, useState, type RefObject } from 'react';
import { prefersReducedMotion } from '../../../../shared/ui/motion';
import { LAST_STOP } from './aceStops';
import type { StoryEnding } from './EndingScreen';
import { ScreenContent } from './ScreenContent';
import { STORY_SCREENS, type StoryScreen } from './storyScreens';

/** The Ace turns over for up to 340 ms without an animation that the browser can list. */
const RESTS_AFTER_INPUT_MS = 400;
const RESTS_AFTER_MOTION_MS = 100;
const LOOKS_AGAIN_AFTER_MS = 100;
const DRAWS_THE_REST_AFTER_MS = 1500;
const DRAWN_FOR_MS = 250;
/** No frame comes while the browser builds a program, so these wait until it has finished. */
const FRAMES_AFTER_DRAWING = 4;
const MOVES_AGAIN = ['pointermove', 'pointerdown', 'click', 'keydown', 'wheel', 'scroll'] as const;
/** The burst and the 2,500 card froze the longest, in the middle of the story's two best moments. */
const HEAVIEST: ReadonlySet<StoryScreen> = new Set(['firstAce', 'collection']);
const doNothing = () => undefined;
const FROM: Partial<Record<StoryScreen, StoryScreen>> = {
  answer: 'question',
  nextDay: 'answer',
  dayFour: 'answer',
  daySeventeen: 'dayFour',
};

type ScreensDrawnAheadProps = Readonly<{
  storyRef: RefObject<HTMLElement | null>;
  current: StoryScreen;
  isLeaving: boolean;
  hasSeenAll: boolean;
  ending: StoryEnding;
}>;

/**
 * On a first visit, Chromium builds a graphics program for each new kind of drawing, and the page stands still
 * meanwhile. That froze the first Ace for 0.4 s and the 2,500 card for 0.5 s. So the later screens are drawn one by one,
 * unseen, while the visitor reads.
 */
export function ScreensDrawnAhead({ storyRef, current, isLeaving, hasSeenAll, ending }: ScreensDrawnAheadProps) {
  const [drawn, setDrawn] = useState<readonly StoryScreen[]>([]);
  const later = STORY_SCREENS.slice(STORY_SCREENS.indexOf(current) + 1);
  const hasMore = later.some((ahead) => !drawn.includes(ahead));
  const rest = useRest(storyRef, current, hasMore && !isLeaving);
  const urgent = drawnAfterShortRest(later, hasSeenAll);
  const order = { none: [], short: urgent, long: [...urgent, ...later] }[rest];
  const screen = order.find((ahead) => !drawn.includes(ahead));

  useEffect(() => {
    if (!screen) return;
    let frame = 0;
    const waitForFrames = (left: number) => {
      if (left === 0) setDrawn((before) => [...before, screen]);
      else frame = requestAnimationFrame(() => waitForFrames(left - 1));
    };
    const timer = setTimeout(() => waitForFrames(FRAMES_AFTER_DRAWING), DRAWN_FOR_MS);
    return () => {
      clearTimeout(timer);
      cancelAnimationFrame(frame);
    };
  }, [screen]);

  if (!screen) return null;
  return (
    <div key={screen} inert aria-hidden="true" className="story story-drawn-ahead" data-screen={screen}>
      <ScreenAhead screen={screen} ending={ending} />
    </div>
  );
}

/** Drawing goes on for a moment after a press, so just before a big moment only that moment is drawn. */
function drawnAfterShortRest([next, ...others]: readonly StoryScreen[], hasSeenAll: boolean) {
  if (next === 'royals' && !hasSeenAll) return [];
  if (HEAVIEST.has(next)) return [next];
  return [...others.filter((screen) => HEAVIEST.has(screen)), next];
}

function ScreenAhead({ screen, ending }: Readonly<{ screen: StoryScreen; ending: StoryEnding }>) {
  const [index, setIndex] = useState(LAST_STOP - 1);
  // A card is drawn in more layers while it lands.
  useEffect(() => {
    const frame = requestAnimationFrame(() => setIndex(LAST_STOP));
    return () => cancelAnimationFrame(frame);
  }, []);
  return (
    <ScreenContent
      shown={{ screen, from: FROM[screen] }}
      isLeaving={false}
      go={doNothing}
      hand={{ index, setIndex: doNothing, hasSeenAll: false, setHasSeenAll: doNothing }}
      ending={{ ...ending, link: null }}
      caughtJoker={false}
      royalsLightUpAtOnce
    />
  );
}

type Rest = Readonly<{ on: StoryScreen; length: 'none' | 'short' | 'long' }>;

/** Rest is when nothing moves on the screen and the visitor does nothing, so nobody sees the page stand still. */
function useRest(storyRef: RefObject<HTMLElement | null>, current: StoryScreen, isAsked: boolean) {
  const [rest, setRest] = useState<Rest>({ on: current, length: 'none' });
  useEffect(() => {
    if (!isAsked || prefersReducedMotion() || isSafari()) return;
    let restsFrom = performance.now() + RESTS_AFTER_INPUT_MS;
    const setLength = (length: Rest['length']) =>
      setRest((before) => (before.on === current && before.length === length ? before : { on: current, length }));
    const waitAfterInput = () => {
      restsFrom = performance.now() + RESTS_AFTER_INPUT_MS;
      setLength('none');
    };
    const timer = setInterval(() => {
      const now = performance.now();
      if (isMoving(storyRef.current)) restsFrom = Math.max(restsFrom, now + RESTS_AFTER_MOTION_MS);
      if (now < restsFrom) setLength('none');
      else setLength(now < restsFrom + DRAWS_THE_REST_AFTER_MS ? 'short' : 'long');
    }, LOOKS_AGAIN_AFTER_MS);
    const listeners = new AbortController();
    for (const type of MOVES_AGAIN) window.addEventListener(type, waitAfterInput, { signal: listeners.signal });
    return () => {
      clearInterval(timer);
      listeners.abort();
      setLength('none');
    };
  }, [storyRef, current, isAsked]);
  // A new screen is drawn once before this effect runs again.
  return isAsked && rest.on === current ? rest.length : 'none';
}

function isMoving(story: HTMLElement | null) {
  if (!story || typeof story.getAnimations !== 'function') return false;
  return story
    .getAnimations({ subtree: true })
    .some(({ playState, effect }) => playState === 'running' && Number.isFinite(effect?.getComputedTiming().endTime));
}

/** Safari doesn't draw with Skia, whose programs cause the freeze, so drawing ahead would only cost an iPhone battery. */
function isSafari() {
  return typeof CSS !== 'undefined' && CSS.supports?.('hanging-punctuation', 'first');
}
