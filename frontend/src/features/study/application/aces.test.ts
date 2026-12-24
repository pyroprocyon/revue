import { expect, it } from 'vitest';
import { aceFinish } from './aces';

it.each([
  [1, 'deep-indigo'],
  [10, 'deep-indigo'],
  [25, 'bright-indigo'],
  [50, 'bright-indigo'],
  [100, 'emerald'],
  [250, 'emerald'],
  [500, 'ruby'],
  [1000, 'diamond'],
  [2000, 'onyx-violet'],
  [3000, 'onyx-cyan'],
  [4000, 'onyx-pink'],
  [5000, 'spectrum'],
  [12_000, 'spectrum'],
])('gives %i Aces the %s finish', (aces, finish) => {
  expect(aceFinish(aces)).toBe(finish);
});
