import { describe, expect, it } from 'vitest';
import type { CardCounts, ClimbBar } from '../application/climb';
import {
  barDateText,
  barTagText,
  changeText,
  headline,
  rescueText,
  shortCountText,
  spokenBar,
  todayLines,
} from './climbPresentation';

const TODAY = '2026-12-16';
const DAY = { count: 1, unit: 'DAYS' } as const;
const days = (count: number) => ({ count, unit: 'DAYS' }) as const;
const months = (count: number) => ({ count, unit: 'MONTHS' }) as const;

function cards(started: number, fading: number, faded = fading): CardCounts {
  return { started, safe: started - fading, fading, faded, rescued: faded - fading };
}

it.each([
  [999, '999'],
  [1000, '1k'],
  [1290, '1.2k'],
  [14_681, '14.6k'],
  [109_600, '109k'],
])('shortens %i to %s and never rounds up', (count, text) => {
  expect(shortCountText(count)).toBe(text);
});

it('leads with the fading cards only while today can ask one', () => {
  expect(headline({ today: cards(620, 64), ready: 62 })).toEqual({ count: 64, state: 'fading' });
  expect(headline({ today: cards(620, 11), ready: 0 })).toEqual({ count: 609, state: 'safe' });
});

describe('the words under the number', () => {
  const lines = (today: CardCounts, waiting: number, first: { isFirstDay?: boolean; nextFading?: string } = {}) =>
    todayLines(
      { today, ready: today.fading - waiting, waiting, isFirstDay: false, nextFading: null, ...first },
      TODAY,
    ).join(' ');

  it('promise every card when none waits for a later day', () => {
    expect(lines(cards(620, 64), 0)).toBe('Get them right and all 620 stay yours.');
    expect(lines(cards(620, 1), 0)).toBe('Get it right and all 620 stay yours.');
    expect(lines(cards(1, 1), 0)).toBe('Get it right and it stays yours.');
  });

  it('promise only what today can change when some wait', () => {
    expect(lines(cards(620, 64), 2)).toBe('Get today’s 62 right and 618 stay yours.');
    expect(lines(cards(3, 3), 2)).toBe('Get today’s 1 right and 1 stays yours.');
  });

  it('say that missed cards come back', () => {
    expect(lines(cards(120, 1), 1)).toBe('out of 120. 1 slipped and will be back.');
    expect(lines(cards(1, 1), 1, { isFirstDay: true })).toBe('out of 1. 1 slipped and will be back.');
  });

  it('say when the first cards start to slip away', () => {
    const first = (nextFading: string) => lines(cards(10, 0), 0, { isFirstDay: true, nextFading });
    expect(first('2026-12-17')).toBe('They start to slip away tomorrow.');
    expect(first('2026-12-19')).toBe('They start to slip away on Saturday.');
    expect(first('2026-12-22')).toBe('They start to slip away on Tuesday.');
    expect(first('2026-12-23'), 'next week’s Wednesday').toBe('They start to slip away on Dec 23.');
    expect(lines(cards(1, 0), 0, { isFirstDay: true, nextFading: '2026-12-19' })).toBe(
      'It starts to slip away on Saturday.',
    );
  });

  it('say so on a day without a fading card', () => {
    expect(lines(cards(120, 0), 0)).toBe('Nothing slipped today. That’s every card.');
    expect(lines(cards(1, 0), 0)).toBe('Nothing slipped today. That’s your only card.');
  });
});

it('counts rescued cards against the ones that faded, in words that stay on one line', () => {
  expect(rescueText(cards(620, 11, 64))).toBe('53 of 64 caught\u00a0in\u00a0time');
  expect(rescueText(cards(620, 0, 64))).toBe('All 64 caught\u00a0in\u00a0time');
  expect(rescueText(cards(620, 0, 1))).toBe('1 caught\u00a0in\u00a0time');
});

it('compares safe cards with an earlier day', () => {
  expect(changeText({ way: 'up', by: 67, sinceDays: 30 })).toEqual({
    amount: '67 more',
    than: 'are yours than 30 days ago',
  });
  expect(changeText({ way: 'down', by: 12_330, sinceDays: 365 })).toEqual({
    amount: '12.3k fewer',
    than: 'are yours than a year ago',
  });
  expect(changeText({ way: 'up', by: 1, sinceDays: 7 })).toEqual({
    amount: '1 more',
    than: 'is yours than 7 days ago',
  });
  expect(changeText({ way: 'same', by: 0, sinceDays: 7 })).toEqual({ amount: 'Same', than: 'as 7 days ago' });
});

it.each([
  [days(1), '2026-12-05', '2026-12-05', 'Dec 5'],
  [days(14), '2026-12-05', '2026-12-18', 'Dec 5 to 18'],
  [days(7), '2026-11-30', '2026-12-06', 'Nov 30 to Dec 6'],
  [days(7), '2025-12-29', '2026-01-04', 'Dec 29, 2025 to Jan 4'],
  [days(14), '2025-10-06', '2025-10-19', 'Oct 6 to 19, 2025'],
  [months(1), '2026-10-01', '2026-10-31', 'October'],
  [months(1), '2025-10-01', '2025-10-31', 'October 2025'],
  [months(3), '2026-10-01', '2026-10-09', 'October'],
  [months(6), '2024-01-01', '2024-06-30', 'Jan to Jun 2024'],
  [months(12), '2024-01-01', '2024-12-31', '2024'],
])('names a bar of %o', (barLength, start, end, text) => {
  expect(barDateText({ start, end }, { barLength }, TODAY)).toBe(text);
});

it.each([
  [days(7), '2026-11-02', 'Nov 2'],
  [months(6), '2024-07-01', 'Jul 2024'],
  [months(12), '2024-01-01', '2024'],
])('names a bar of %o with one date on the tag', (barLength, start, text) => {
  expect(barTagText({ start }, { barLength })).toBe(text);
});

it('speaks everything a bar shows', () => {
  const bar: ClimbBar = {
    ...cards(620, 8, 107),
    start: '2026-12-12',
    end: '2026-12-14',
    milestone: { aces: 100, reachedOn: '2026-12-13' },
    exams: [
      { name: 'Ethics quiz', date: '2026-12-12' },
      { name: 'Finals', date: '2026-12-13' },
    ],
  };
  const latest = { ...bar, start: TODAY, end: TODAY, milestone: null };
  const climb = { barLength: days(3), bars: [bar, latest] };
  expect(spokenBar(bar, climb, TODAY)).toBe(
    'Dec 12 to 14, 612 cards still yours, 8 slipping away, 99 of 107 caught\u00a0in\u00a0time, 100 Aces, Dec 13, Exam: Ethics quiz, Dec 12, and 1 more exam',
  );
  expect(spokenBar(latest, climb, TODAY), 'today names no exam').toBe('Today, 612 cards still yours, 8 slipping away');
  expect(spokenBar({ ...bar, rescued: 0, exams: [] }, { barLength: DAY, bars: [] }, TODAY)).not.toContain('caught');
});
