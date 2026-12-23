import { describe, expect, it } from 'vitest';
import { nextCodeTime } from './recoveryEmailProblems';

const until = (end: Date) => ({ elapsed: 0, wall: end.getTime() });
const eightTomorrow = new Date(2026, 11, 24, 8, 0);

describe('when codes work again', () => {
  it('names the time, and the day when it is tomorrow', () => {
    expect(nextCodeTime(until(eightTomorrow), new Date(2026, 11, 23, 14, 0))).toBe('8:00\u00a0AM tomorrow');
    expect(nextCodeTime(until(eightTomorrow), new Date(2026, 11, 24, 0, 5))).toBe('8:00\u00a0AM');
  });

  it('rounds to the minute, because the device’s clock can be a few seconds off', () => {
    const almostEight = new Date(eightTomorrow.getTime() - 4_000);
    expect(nextCodeTime(until(almostEight), new Date(2026, 11, 23, 14, 0))).toBe('8:00\u00a0AM tomorrow');
  });
});
