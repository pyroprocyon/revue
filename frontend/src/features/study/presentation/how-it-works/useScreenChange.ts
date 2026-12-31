import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { appearanceSettings, applyAppearance } from '../../../../shared/ui/appearance';
import { prefersReducedMotion } from '../../../../shared/ui/motion';
import { coverPage, leavingTime, showThemeOf, startLeaving, uncoverPage } from './stageMotion';
import { isShownInTheDark, type StoryScreen } from './storyScreens';

type Change = `${StoryScreen}>${StoryScreen}`;

const CARD_STAYS: ReadonlySet<Change> = new Set([
  'question>answer',
  'answer>nextDay',
  'nextDay>answer',
  'answer>dayFour',
  'dayFour>answer',
  'dayFour>daySeventeen',
  'daySeventeen>dayFour',
  'faceDown>firstAce',
]);

export type ShownScreen = Readonly<{ screen: StoryScreen; from?: StoryScreen; travelsFrom?: DOMRect }>;

/** Removing the focused element makes Chromium lay out the old and the new screen together. The new title takes focus next. */
function releaseFocus(story: HTMLElement) {
  const { activeElement } = document;
  if (activeElement instanceof HTMLElement && story.contains(activeElement)) activeElement.blur();
}

/** Keeps the old screen until its cards have left, so the cards of two screens never overlap. */
export function useScreenChange(next: StoryScreen) {
  const storyRef = useRef<HTMLDivElement>(null);
  const veilRef = useRef<HTMLDivElement>(null);
  const isCovered = useRef(false);
  const [shown, setShown] = useState<ShownScreen>({ screen: next });

  const changesAtOnce = CARD_STAYS.has(`${shown.screen}>${next}`) || prefersReducedMotion();
  if (next !== shown.screen && changesAtOnce) setShown({ screen: next, from: shown.screen });

  useLayoutEffect(() => {
    const { screen } = shown;
    const story = storyRef.current;
    const veil = veilRef.current;
    if (next === screen || !story || !veil) return;
    const cardTravels = screen === 'firstAce' && next === 'collection';
    const travelsFrom = cardTravels ? story.querySelector('[data-travels]')?.getBoundingClientRect() : undefined;
    const leaving = startLeaving(story, screen, next);
    const themeStays = isShownInTheDark(next) === isShownInTheDark(screen);
    const cover = themeStays ? null : coverPage(veil, next, leavingTime(screen, next));
    const timer = setTimeout(
      () => {
        isCovered.current = cover !== null;
        releaseFocus(story);
        setShown({ screen: next, from: screen, travelsFrom });
      },
      leavingTime(screen, next),
    );
    return () => {
      clearTimeout(timer);
      for (const animation of leaving) animation.cancel();
      cover?.cancel();
    };
  }, [next, shown]);

  useLayoutEffect(() => {
    showThemeOf(shown.screen);
    if (!isCovered.current || !veilRef.current) return;
    isCovered.current = false;
    return uncoverPage(veilRef.current);
  }, [shown]);

  useEffect(() => {
    // The device or another tab can change the theme, and the app's own listener then drops the dark of this screen.
    const keepTheme = () => showThemeOf(shown.screen);
    const device = window.matchMedia(appearanceSettings.darkQuery);
    device.addEventListener('change', keepTheme);
    window.addEventListener('storage', keepTheme);
    return () => {
      device.removeEventListener('change', keepTheme);
      window.removeEventListener('storage', keepTheme);
    };
  }, [shown.screen]);

  useLayoutEffect(() => () => applyAppearance(appearanceSettings), []);

  return { storyRef, veilRef, shown, isLeaving: next !== shown.screen };
}
