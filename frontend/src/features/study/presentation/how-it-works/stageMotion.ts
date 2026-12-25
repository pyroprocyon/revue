import {
  appearanceSettings,
  applyAppearance,
  savedAppearance,
  showDarkAppearance,
} from '../../../../shared/ui/appearance';
import { motionDuration } from '../../../../shared/ui/motion';
import { isShownInTheDark, type StoryScreen } from './storyScreens';

/** The lights go down slowly while the question card turns away, and the same card turns in face down. */
function turnsFaceDown(screen: StoryScreen, next: StoryScreen) {
  return next === 'faceDown' && !isShownInTheDark(screen);
}

export function leavingTime(screen: StoryScreen, next: StoryScreen) {
  if (turnsFaceDown(screen, next)) return motionDuration('--duration-spring');
  return motionDuration(screen === 'opening' ? '--duration-leave' : '--duration-fade');
}

/** Each animation starts from where the card is now, because a visitor can go on before a card has landed. */
export function startLeaving(story: HTMLElement, screen: StoryScreen, next: StoryScreen): Animation[] {
  const stage = story.querySelector('.story-stage');
  if (!stage) return [];
  const timing = { duration: leavingTime(screen, next), easing: 'ease-in', fill: 'forwards' } as const;
  if (screen === 'firstAce' && next === 'collection') {
    return [...stage.querySelectorAll('.story-burst')].map((burst) => burst.animate({ opacity: 0 }, timing));
  }
  if (screen === 'opening') {
    const cards = [...stage.querySelectorAll('.story-card')];
    return [
      ...cards.map((card) => card.animate({ transform: 'rotate(-2deg) scale(.8)' }, timing)),
      stage.animate([{ opacity: 1, offset: 0.6 }, { opacity: 0 }], timing),
    ];
  }
  if (turnsFaceDown(screen, next)) return [stage.animate({ transform: 'scaleX(0)' }, timing)];
  return [stage.animate({ opacity: 0 }, timing)];
}

/** Covers the page in the next theme's own background, so no frame mixes the two themes. */
export function coverPage(veil: HTMLElement, next: StoryScreen, duration: number) {
  const theme = themeOf(next);
  if (document.documentElement.dataset.theme === theme) return null;
  veil.dataset.covers = theme;
  return veil.animate({ opacity: [0, 1] }, { duration, easing: 'ease-out', fill: 'forwards' });
}

function themeOf(screen: StoryScreen) {
  if (isShownInTheDark(screen)) return 'dark';
  const saved = savedAppearance();
  if (saved !== 'system') return saved;
  return window.matchMedia(appearanceSettings.darkQuery).matches ? 'dark' : 'light';
}

export function showThemeOf(screen: StoryScreen) {
  if (isShownInTheDark(screen)) showDarkAppearance();
  else applyAppearance(appearanceSettings);
}

/** Recoloring the page can take over 100 ms, so the veil starts to fade two frames later, with the new colors drawn. */
export function uncoverPage(veil: HTMLElement) {
  const cover = veil.animate({ opacity: [1, 1] }, { fill: 'forwards' });
  let frame = requestAnimationFrame(() => {
    frame = requestAnimationFrame(() => {
      cover.cancel();
      veil.animate({ opacity: [1, 0] }, { duration: motionDuration('--duration-rise'), easing: 'ease-in-out' });
    });
  });
  return () => {
    cancelAnimationFrame(frame);
    cover.cancel();
  };
}
