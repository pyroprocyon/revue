import { describe, expect, it } from 'vitest';
import type { ClimbStep } from '../application/climb';
import {
  firstWeeksText,
  gainText,
  latestChangeText,
  shortCountText,
  stepChangeText,
  stepDateText,
  stepEvents,
} from './climbPresentation';

const TODAY = '2026-12-16';
const step: ClimbStep = {
  start: '2026-12-01',
  end: '2026-12-14',
  total: 40,
  gain: 12,
  ranOutOfCards: false,
  isAway: false,
  daysAwayBefore: null,
  exams: [],
};

it.each([
  [999, '999'],
  [1000, '1k'],
  [1290, '1.2k'],
  [14_681, '14.6k'],
  [109_600, '109k'],
])('shortens %i to %s and never rounds up', (count, text) => {
  expect(shortCountText(count)).toBe(text);
});

it('shortens a large gain only where the arrow needs the room', () => {
  expect(gainText(0, false)).toBe('0');
  expect(gainText(9999, false)).toBe('+9,999');
  expect(gainText(12_330, false)).toBe('+12.3k');
  expect(gainText(12_330, true)).toBe('+12,330');
});

it.each([
  [{ days: 1 }, '2026-12-05', '2026-12-05', 'Dec 5'],
  [{ days: 14 }, '2026-12-05', '2026-12-18', 'Dec 5 to 18'],
  [{ days: 7 }, '2026-11-30', '2026-12-06', 'Nov 30 to Dec 6'],
  [{ days: 7 }, '2025-12-29', '2026-01-04', 'Dec 29, 2025 to Jan 4'],
  [{ days: 14 }, '2025-10-06', '2025-10-19', 'Oct 6 to 19, 2025'],
  [{ months: 1 }, '2026-10-01', '2026-10-31', 'October'],
  [{ months: 1 }, '2025-10-01', '2025-10-31', 'October 2025'],
  [{ months: 3 }, '2026-10-01', '2026-10-09', 'October'],
  [{ months: 6 }, '2024-01-01', '2024-06-30', 'Jan to Jun 2024'],
  [{ months: 12 }, '2024-01-01', '2024-12-31', '2024'],
])('names a step of %o', (stepLength, start, end, text) => {
  expect(stepDateText({ start, end }, { stepLength }, TODAY)).toBe(text);
});

it.each([
  [{ days: 1 }, 'day'],
  [{ days: 3 }, '3 days'],
  [{ days: 7 }, 'week'],
  [{ days: 14 }, '2 weeks'],
  [{ months: 1 }, 'month'],
  [{ months: 6 }, '6 months'],
  [{ months: 12 }, 'year'],
])('compares a step of %o with the %s before', (stepLength, span) => {
  expect(stepChangeText({ way: 'up', by: 3 }, { stepLength })).toEqual({
    amount: '3 more',
    than: `than the ${span} before`,
  });
});

it('says fewer and the same', () => {
  expect(latestChangeText({ way: 'down', by: 1200 }, { days: 30 })).toEqual({
    amount: '1,200 fewer',
    than: 'than the 30 days before',
  });
  expect(latestChangeText({ way: 'same', by: 0 }, { days: 7 })).toEqual({
    amount: 'Same',
    than: 'as the 7 days before',
  });
});

describe('what else happened', () => {
  const quiz = { name: 'Ethics quiz', date: '2026-12-10' };
  const long = { name: 'Medical-Surgical Nursing 2 practicum', date: '2025-12-10' };

  it('gives an exam its date while the name is short, and counts the others', () => {
    expect(stepEvents({ ...step, exams: [quiz] }, TODAY).exam).toEqual({
      text: 'Ethics quiz, Dec\u00a010',
      others: '',
    });
    expect(stepEvents({ ...step, exams: [long, quiz, quiz] }, TODAY).exam).toEqual({
      text: long.name,
      others: ' +2 exams',
    });
  });

  it('says when the learner came back, or was away', () => {
    expect(stepEvents(step, TODAY)).toEqual({ exam: null, away: null });
    expect(stepEvents({ ...step, daysAwayBefore: 12 }, TODAY).away).toBe('Back after 12\u00a0days away');
    expect(stepEvents({ ...step, isAway: true }, TODAY).away).toBe('Days away from Revue');
  });
});

it('gives a new learner the next goal', () => {
  expect(firstWeeksText({ counts: 'cards', total: 30 }, 1).next).toBe('Next stop: your first Ace.');
  expect(firstWeeksText({ counts: 'aces', total: 24 }, 25).next).toBe('1 more to reach 25 Aces.');
});
