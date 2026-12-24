import { expect, it } from 'vitest';
import { facets, gemColor } from './gemStone';

it.each([
  [-1, 'color-mix(in srgb, var(--gem-2) 0%, var(--gem-1))'],
  [0, 'color-mix(in srgb, var(--gem-2) 0%, var(--gem-1))'],
  [0.5, 'color-mix(in srgb, var(--gem-3) 50%, var(--gem-2))'],
  [1, 'color-mix(in srgb, var(--gem-4) 100%, var(--gem-3))'],
  [2, 'color-mix(in srgb, var(--gem-4) 100%, var(--gem-3))'],
])('colors a stone of lightness %d between the gem’s own colors', (lightness, color) => {
  expect(gemColor(lightness)).toBe(color);
});

it.each([45, -45])('lights one side of a stone turned by %d degrees and leaves the other dark', (degrees) => {
  const light = facets(degrees).map((facet) => facet.light);
  expect(light).toHaveLength(8);
  expect(Math.max(...light)).toBeGreaterThan(0.6);
  expect(Math.min(...light)).toBeLessThan(-0.6);
});
