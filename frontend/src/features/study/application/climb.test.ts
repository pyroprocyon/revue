import { describe, expect, it } from 'vitest';
import { climbMemory, daysAgo } from '../../../test/climbMemory';
import { climbRanges, readClimb, type ClimbHistory } from './climb';

const TODAY = '2026-12-16';
const PHONE_BARS = 11;
const ace = (aces: number, days: number) => ({ aces, reachedOn: daysAgo(TODAY, days) });

function historyOf(days: number, change: Partial<ClimbHistory> = {}): ClimbHistory {
  return { memory: climbMemory({ today: TODAY, days }), milestones: [ace(1, 10)], exams: [], ...change };
}

describe('the bars', () => {
  it.each([
    [5, 1, 'DAYS'],
    [20, 2, 'DAYS'],
    [130, 14, 'DAYS'],
    [300, 1, 'MONTHS'],
    [1460, 6, 'MONTHS'],
  ])('cover %i days in the shortest length that fits: %i %s', (days, count, unit) => {
    const climb = readClimb(historyOf(days), PHONE_BARS);
    expect(climb.barLength).toEqual({ count, unit });
    expect(climb.bars.length).toBeLessThanOrEqual(PHONE_BARS);
  });

  it('use the longest length when none fits', () => {
    expect(readClimb(historyOf(1460), 2).barLength).toEqual({ count: 12, unit: 'MONTHS' });
  });

  it('count safe cards, and as rescued the ones that faded and are safe at the end', () => {
    const memory = climbMemory({ today: TODAY, days: 20, started: 620, fading: 64, faded: 152 });
    const { bars, today } = readClimb(historyOf(20, { memory }), PHONE_BARS, 'week');
    expect(bars).toHaveLength(7);
    expect(bars.at(-1)).toMatchObject({ started: 620, safe: 556, fading: 64, faded: 152, rescued: 88 });
    expect(today).toMatchObject({ safe: 556, rescued: 88 });
  });

  it('carry the largest milestone and every exam of their days', () => {
    const exam = (name: string, days: number) => ({ name, date: daysAgo(TODAY, days) });
    const milestones = [ace(1, 90), ace(25, 30), ace(100, 30)];
    const exams = [exam('Midterms', 30), exam('Quiz', 29)];
    const { bars } = readClimb(historyOf(100, { milestones, exams }), PHONE_BARS);
    const bar = bars.find(({ start, end }) => start <= daysAgo(TODAY, 30) && end >= daysAgo(TODAY, 30))!;
    expect(bar.milestone?.aces).toBe(100);
    expect(bar.exams.map(({ name }) => name)).toEqual(['Midterms', 'Quiz']);
  });

  it('leave an old exam out of today’s long bar, and keep it in a shorter time', () => {
    const exams = [{ name: 'Ethics quiz', date: '2026-11-10' }];
    const memory = climbMemory({ today: TODAY, days: 1460 });
    expect(readClimb(historyOf(1460, { memory, exams }), PHONE_BARS).bars.at(-1)!.exams).toEqual([]);
    const november = readClimb(historyOf(1460, { memory, exams }), PHONE_BARS, 'year').bars.at(-2)!;
    expect(november.exams).toEqual(exams);
  });

  it('keep only the exams of the last 7 days in today’s long bar for a learner of less than 60 days', () => {
    const exams = [8, 6].map((days) => ({ name: `${days} days ago`, date: daysAgo(TODAY, days) }));
    const today = readClimb(historyOf(50, { exams }), 5).bars.at(-1)!;
    expect(today.start).toBe('2026-12-07');
    expect(today.exams.map(({ name }) => name)).toEqual(['6 days ago']);
  });

  it('keep an exam from the first of a month of 31 days in the year', () => {
    const exams = [{ name: 'Finals', date: '2026-12-01' }];
    const memory = climbMemory({ today: '2026-12-31', days: 400 });
    expect(readClimb(historyOf(400, { memory, exams }), PHONE_BARS, 'year').bars.at(-1)!.exams).toEqual(exams);
  });
});

describe('the times', () => {
  it.each([
    [14, []],
    [15, ['week', 'all']],
    [31, ['week', 'month', 'all']],
    [366, ['week', 'month', 'year', 'all']],
  ])('after %i days are %j', (days, ranges) => {
    expect(climbRanges(climbMemory({ today: TODAY, days }))).toEqual(ranges);
  });

  it('fall back to the whole climb when the picked one is gone', () => {
    const climb = readClimb(historyOf(10), PHONE_BARS, 'month');
    expect(climb.range).toBe('all');
    expect(climb.rescueTime).toEqual(climb.today);
  });

  it('rescue over the whole time, and only today in the whole climb', () => {
    const memory = climbMemory({ today: TODAY, days: 40, started: 620, fading: 64, faded: 64, fadedInRange: 152 });
    expect(readClimb(historyOf(40, { memory }), PHONE_BARS).rescueTime.rescued).toBe(0);
    expect(readClimb(historyOf(40, { memory }), PHONE_BARS, 'week').rescueTime.rescued).toBe(88);
  });
});

describe('the arrow', () => {
  const changeAfter = (days: number, range: 'all' | 'year' = 'all', safeBefore = 50) =>
    readClimb(
      historyOf(days, { memory: climbMemory({ today: TODAY, days, started: 60, fading: 0, safeBefore }) }),
      PHONE_BARS,
      range,
    ).change;

  it('looks back a week for a new learner, then a month, and a year on request', () => {
    expect(changeAfter(14)).toBeNull();
    expect(changeAfter(59)).toEqual({ way: 'up', by: 10, sinceDays: 7 });
    expect(changeAfter(60)).toEqual({ way: 'up', by: 10, sinceDays: 30 });
    expect(changeAfter(400)).toMatchObject({ sinceDays: 30 });
    expect(changeAfter(400, 'year')).toMatchObject({ sinceDays: 365 });
  });

  it('points down for fewer safe cards, and nowhere for as many', () => {
    expect(changeAfter(60, 'all', 75)).toMatchObject({ way: 'down', by: 15 });
    expect(changeAfter(60, 'all', 60)).toMatchObject({ way: 'same', by: 0 });
  });
});

it('knows the cards that wait for a later day, the first day and the way to the first Ace', () => {
  const memory = climbMemory({ today: TODAY, days: 30, started: 20, fading: 5, waiting: 2 });
  const before = readClimb(historyOf(30, { memory, milestones: [] }), PHONE_BARS);
  expect(before).toMatchObject({ ready: 3, waiting: 2, isFirstDay: false, hasAce: false, isStarting: true });
  expect(readClimb(historyOf(21), PHONE_BARS).isStarting).toBe(true);
  expect(readClimb(historyOf(22), PHONE_BARS).isStarting).toBe(false);
  expect(readClimb(historyOf(1), PHONE_BARS).isFirstDay).toBe(true);
});
