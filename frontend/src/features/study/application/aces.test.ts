import { expect, it } from 'vitest';
import { aceFinish } from './aces';

it.each([
  [1, 'deep-indigo'],
  [25, 'sapphire'],
  [100, 'emerald'],
  [500, 'ruby'],
  [1000, 'diamond'],
  [2500, 'spectrum'],
  [7500, 'spectrum'],
])('gives %i Aces the %s finish', (aces, finish) => {
  expect(aceFinish(aces)).toBe(finish);
});
