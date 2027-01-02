import { expect, it } from 'vitest';
import storyStyles from './how-it-works/story.css?raw';
import royalCardStyles from './royal-card.css?raw';

const MOVED_WITHOUT_REDRAWING = ['opacity', 'rotate', 'scale', 'transform', 'translate'];

function animatedProperties(styles: string) {
  const keyframes = styles.matchAll(/@keyframes [\w-]+ \{((?:[^{}]*\{[^{}]*\})*)/g);
  return [...keyframes].flatMap(([, steps]) => [...steps!.matchAll(/([\w-]+):/g)].map(([, property]) => property!));
}

it.each([
  ['How it works', storyStyles],
  ['the Queen and the King', royalCardStyles],
])('the animations of %s move without redrawing the cards, which dropped frames on phones', (_, styles) => {
  const animated = new Set(animatedProperties(styles));
  expect(animated.size).toBeGreaterThan(0);
  expect([...animated].filter((property) => !MOVED_WITHOUT_REDRAWING.includes(property))).toEqual([]);
});
