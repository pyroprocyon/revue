import { expect, it } from 'vitest';
import { dayCardScene } from './dayCardScene';

function sceneName(day: number) {
  const { hour, horizon } = dayCardScene(day);
  return `${hour.name}, ${horizon}`;
}

it.each([
  [1, 'First Light, hills'],
  [15, 'Almost Dawn, hills'],
  [16, 'First Light, sea'],
  [105, 'Almost Dawn, mountains'],
  [106, 'First Light, hills'],
  [1078, 'Quiet Hours, sea'],
])('day %i shows %s', (day, scene) => {
  expect(sceneName(day)).toBe(scene);
});

it('repeats no card in 105 study days', () => {
  const scenes = Array.from({ length: 105 }, (_, index) => sceneName(index + 1));
  expect(new Set(scenes).size).toBe(105);
});
