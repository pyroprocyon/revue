import { useEffect, useState, type RefObject } from 'react';
import { LAST_STOP } from './aceStops';
import type { StoryEnding } from './EndingScreen';
import { ScreenContent } from './ScreenContent';
import { STORY_SCREENS, type StoryScreen } from './storyScreens';
import { useDrawn, useRest } from '../drawnAheadTiming';
import '../drawn-ahead.css';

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
 * A first visit froze at the first Ace for 0.4 s and at the 2,500 card for 0.5 s. So the later screens are drawn one by
 * one, unseen, while the visitor reads.
 */
export function ScreensDrawnAhead({ storyRef, current, isLeaving, hasSeenAll, ending }: ScreensDrawnAheadProps) {
  const [drawn, setDrawn] = useState<readonly StoryScreen[]>([]);
  const later = STORY_SCREENS.slice(STORY_SCREENS.indexOf(current) + 1);
  const hasMore = later.some((ahead) => !drawn.includes(ahead));
  const rest = useRest(storyRef, current, hasMore && !isLeaving);
  const urgent = drawnAfterShortRest(later, hasSeenAll);
  const order = { none: [], short: urgent, long: [...urgent, ...later] }[rest];
  const screen = order.find((ahead) => !drawn.includes(ahead));

  useDrawn(screen, (shown) => setDrawn((before) => [...before, shown]));

  if (!screen) return null;
  return (
    <div key={screen} inert aria-hidden="true" className="story drawn-ahead" data-screen={screen}>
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
