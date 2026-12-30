import { describe, expect, it } from 'vitest';
import { climbRanges, isFreshClimb, readClimb, stepChange, type ClimbDay, type ClimbHistory } from './climb';

const PHONE_STEPS = 11;
const TODAY = '2026-12-16';

function daysAgo(days: number) {
  return new Date(Date.parse(TODAY) - days * 86_400_000).toISOString().slice(0, 10);
}

function studied(day: string, counts: Partial<ClimbDay> = {}): ClimbDay {
  return { day, ratings: 20, goodOrEasy: 15, newCards: 0, newAces: 0, ...counts };
}

/** One rating day for each number, ending today. */
function everyDay(newAces: readonly number[], change: Partial<ClimbHistory> = {}): ClimbHistory {
  const days = newAces.map((aces, index) =>
    studied(daysAgo(newAces.length - 1 - index), { newAces: aces, newCards: 5 }),
  );
  const count = newAces.reduce((sum, aces) => sum + aces, 0);
  return {
    today: TODAY,
    aces: count,
    cardsStarted: 5 * days.length + count,
    firstAceOn: days.find((day) => day.newAces > 0)?.day ?? null,
    days,
    exams: [],
    ...change,
  };
}

const repeat = (days: number, aces: number) => Array.from({ length: days }, () => aces);

describe('the steps', () => {
  it.each([
    [5, { days: 1 }, 5],
    [20, { days: 2 }, 10],
    [32, { days: 3 }, 11],
    [70, { days: 7 }, 11],
    [130, { days: 14 }, 10],
    [300, { months: 1 }, 11],
    [900, { months: 3 }, 11],
    [1460, { months: 6 }, 9],
    [4000, { months: 12 }, 11],
  ])('cover %i days in as few cards as fit', (days, stepLength, count) => {
    const climb = readClimb(everyDay(repeat(days, 3)), PHONE_STEPS);
    expect(climb.stepLength).toEqual(stepLength);
    expect(climb.steps).toHaveLength(count);
    expect(climb.steps.at(-1)).toMatchObject({ end: TODAY, total: 3 * days });
    expect(climb.steps.reduce((sum, { gain }) => sum + gain, 0)).toBe(3 * days);
    climb.steps.slice(1).forEach(({ start }, index) => {
      expect(Date.parse(start) - Date.parse(climb.steps[index].end), 'no day is left out').toBe(86_400_000);
    });
  });

  it('start weeks on Monday and quarters in January, April, July or October', () => {
    expect(readClimb(everyDay(repeat(70, 1)), PHONE_STEPS).steps[0].start).toBe('2026-10-05');
    expect(readClimb(everyDay(repeat(900, 1)), PHONE_STEPS).steps[0].start).toBe('2024-04-01');
  });

  it('begin with the first Ace, and with the first card before it', () => {
    const history = everyDay([0, 0, 0, 1, 2]);
    expect(readClimb(history, PHONE_STEPS)).toMatchObject({
      counts: 'aces',
      total: 3,
      steps: [{ gain: 1 }, { gain: 2 }],
    });
    const before = everyDay([0, 0, 0]);
    expect(readClimb(before, PHONE_STEPS)).toMatchObject({ counts: 'cards', total: 15 });
    expect(readClimb(before, PHONE_STEPS).steps.map(({ total }) => total)).toEqual([5, 10, 15]);
  });

  it('put Aces from erased days in the first card, so the last one matches the shelf', () => {
    const { steps, total } = readClimb(everyDay([2, 3], { aces: 40 }), PHONE_STEPS);
    expect(total).toBe(40);
    expect(steps.map((step) => step.total)).toEqual([37, 40]);
    expect(steps.map(({ gain }) => gain)).toEqual([2, 3]);
  });

  it('fill the days without a rating', () => {
    const days = [studied(daysAgo(20), { newAces: 30 }), studied(daysAgo(1), { newAces: 4 })];
    const history = { ...everyDay([1]), aces: 34, firstAceOn: daysAgo(20), days };
    expect(readClimb(history, PHONE_STEPS).steps.map(({ gain }) => gain)).toEqual([30, 0, 0, 0, 0, 0, 0, 0, 0, 4, 0]);
  });

  it('still reach today when the first Ace is dated a day ahead at midnight', () => {
    const history = everyDay([1, 1], { firstAceOn: '2026-12-17' });
    expect(readClimb(history, PHONE_STEPS).steps).toMatchObject([{ start: TODAY, end: TODAY, total: 2 }]);
  });

  it('hold the exams of their own days', () => {
    const exams = [
      { name: 'Quiz', date: daysAgo(4) },
      { name: 'Midterm', date: daysAgo(0) },
    ];
    const { steps } = readClimb(everyDay([1, 1, 1, 1, 1], { exams }), PHONE_STEPS);
    expect(steps.map((step) => step.exams.map(({ name }) => name))).toEqual([['Quiz'], [], [], [], ['Midterm']]);
  });

  it('name an exam beside the latest gain only when it is as recent', () => {
    const exams = [
      { name: 'Midterm', date: daysAgo(100) },
      { name: 'Final', date: daysAgo(10) },
    ];
    const climb = readClimb(everyDay(repeat(1460, 1), { exams }), PHONE_STEPS);
    expect(climb.steps.at(-1)!.exams).toHaveLength(2);
    expect(climb.recentExams).toEqual([exams[1]]);
  });

  it('work without the new cards that an older server leaves out', () => {
    const { days, ...history } = everyDay([0, 0]);
    const olderDays = days.map((day) => ({ ...day, newCards: undefined }));
    expect(readClimb({ ...history, days: olderDays }, PHONE_STEPS).steps.map(({ total }) => total)).toEqual([10, 10]);
  });
});

describe('the latest gain', () => {
  it.each([
    ['no Ace yet', repeat(40, 0), true],
    ['13 days since the first', repeat(13, 5), true],
    ['14 days since the first', repeat(14, 5), false],
    ['14 days and 24 Aces', [11, ...repeat(13, 1)], true],
    ['14 days and 25 Aces', [12, ...repeat(13, 1)], false],
  ])('is not compared too soon: %s', (_, aces, isFresh) => {
    const history = everyDay(aces);
    expect(isFreshClimb(history)).toBe(isFresh);
    expect(readClimb(history, PHONE_STEPS, 'week').change === null).toBe(isFresh);
  });

  it.each([
    [59, 7],
    [60, 30],
  ])('covers a week, then a month: %i days since the first Ace', (age, days) => {
    expect(readClimb(everyDay(repeat(age, 2)), PHONE_STEPS)).toMatchObject({ days, gain: 2 * days });
  });

  it.each([
    [[...repeat(40, 2), ...repeat(30, 3)], { way: 'up', by: 30 }],
    [[...repeat(40, 3), ...repeat(30, 2)], { way: 'down', by: 30 }],
    [repeat(70, 2), { way: 'same', by: 0 }],
  ])('goes up, down or stays the same', (aces, change) => {
    expect(readClimb(everyDay(aces, { cardsStarted: 1000 }), PHONE_STEPS, 'month').change).toEqual(change);
  });

  it('is no drop when few cards are left to become an Ace', () => {
    const finished = [...repeat(60, 4), ...repeat(30, 0)];
    const all = readClimb(everyDay(finished, { cardsStarted: 240 }), PHONE_STEPS, 'month');
    expect(all).toMatchObject({ change: null, isRunningOutOfCards: true, gain: 0 });
    const almost = readClimb(everyDay(finished, { cardsStarted: 250 }), PHONE_STEPS);
    expect(almost.isRunningOutOfCards).toBe(true);
    const many = readClimb(everyDay(finished, { cardsStarted: 600 }), PHONE_STEPS, 'month');
    expect(many).toMatchObject({ change: { way: 'down', by: 120 }, isRunningOutOfCards: false });
  });

  it('stays no drop when a learner who finished starts new cards', () => {
    const finished = everyDay([...repeat(60, 4), ...repeat(30, 0)]);
    const days = finished.days.map((day, index) => ({ ...day, newCards: index === 89 ? 100 : 0 }));
    const history = { ...finished, days, cardsStarted: 340 };
    expect(readClimb(history, PHONE_STEPS, 'month')).toMatchObject({ change: null, isRunningOutOfCards: true });
    const climb = readClimb(history, PHONE_STEPS);
    const firstEmpty = climb.steps.findIndex(({ gain }) => gain === 0);
    expect(stepChange(climb, firstEmpty, finished.firstAceOn)).toBeNull();
  });

  it('is no drop while the last slow cards of a finished learner become Aces', () => {
    const history = everyDay([...repeat(60, 0), ...repeat(60, 20), ...repeat(30, 10)], { cardsStarted: 1500 });
    const climbAfter = (daysStudied: number) => {
      const days = history.days.slice(0, daysStudied).map((day, index) => ({ ...day, newCards: index < 100 ? 15 : 0 }));
      const aces = days.reduce((sum, day) => sum + day.newAces, 0);
      return readClimb({ ...history, days, aces }, PHONE_STEPS, 'month');
    };
    expect(climbAfter(149)).toMatchObject({ gain: 290, change: null, isRunningOutOfCards: true });
    expect(climbAfter(135).change, 'the learner stopped two weeks ago').toMatchObject({ way: 'down' });
  });

  it('is a drop for a quarter without any rating, also when nearly all cards are Aces', () => {
    const history = everyDay([...repeat(500, 2), ...repeat(200, 0)], { cardsStarted: 1040 });
    const days = history.days.slice(0, 500).map((day) => ({ ...day, newCards: 2 }));
    const climb = readClimb({ ...history, days }, PHONE_STEPS);
    const empty = climb.steps.findIndex(({ gain }) => gain === 0);
    expect(climb.stepLength).toEqual({ months: 3 });
    expect(stepChange(climb, empty, history.firstAceOn)).toMatchObject({ way: 'down' });
  });

  it('is a drop for a learner who keeps starting cards, also when nearly all are Aces', () => {
    // Ten cards a day for a year, each an Ace after 16 days, with a slower last month.
    const year = Array.from({ length: 365 }, (_, index) => (index < 16 ? 0 : index % 30 < 3 && index > 334 ? 5 : 10));
    const history = everyDay(year);
    const days = history.days.map((day) => ({ ...day, newCards: 10 }));
    const studying = { ...history, days, cardsStarted: 3650 };
    expect(readClimb(studying, PHONE_STEPS, 'month')).toMatchObject({
      change: { way: 'down' },
      isRunningOutOfCards: false,
    });
    expect(readClimb(studying, PHONE_STEPS).steps.some(({ ranOutOfCards }) => ranOutOfCards)).toBe(false);
  });

  it('is still a drop when a learner stops with many cards left', () => {
    const climb = readClimb(
      everyDay([...repeat(60, 4), ...repeat(30, 0)], { cardsStarted: 450 }),
      PHONE_STEPS,
      'month',
    );
    expect(climb).toMatchObject({ change: { way: 'down', by: 120 }, isRunningOutOfCards: false });
  });

  it('gives a small finished collection no goal it can’t reach', () => {
    const small = [...repeat(20, 1), ...repeat(70, 0)];
    expect(readClimb(everyDay(small, { cardsStarted: 20 }), PHONE_STEPS)).toMatchObject({
      isFresh: false,
      isRunningOutOfCards: true,
    });
    expect(readClimb(everyDay(small, { cardsStarted: 21 }), PHONE_STEPS).isFresh).toBe(true);
    expect(readClimb(everyDay([1], { cardsStarted: 1 }), PHONE_STEPS).isFresh, 'the first Ace has its days').toBe(true);
  });

  it('still goes up when the last cards become Aces', () => {
    const climb = readClimb(
      everyDay([...repeat(60, 1), ...repeat(30, 2)], { cardsStarted: 120 }),
      PHONE_STEPS,
      'month',
    );
    expect(climb).toMatchObject({ change: { way: 'up', by: 30 }, isRunningOutOfCards: false });
  });
});

describe('a range', () => {
  it.each([
    [30, ['week', 'all']],
    [31, ['week', 'month', 'all']],
    [365, ['week', 'month', 'all']],
    [366, ['week', 'month', 'year', 'all']],
  ])('is offered only when the climb is longer: %i days', (age, ranges) => {
    expect(climbRanges(everyDay(repeat(age, 2)))).toEqual(ranges);
  });

  it('is not offered to a new learner', () => {
    expect(climbRanges(everyDay(repeat(13, 5)))).toEqual([]);
    expect(climbRanges(everyDay(repeat(40, 0)))).toEqual([]);
  });

  it.each([
    ['week', 7, daysAgo(6), 14],
    ['month', 30, daysAgo(29), 60],
    ['year', 12, '2026-01-01', 700],
  ] as const)('has a card for each day, or for each month of a year: %s', (range, cards, start, gain) => {
    const { steps, ...climb } = readClimb(everyDay(repeat(800, 2)), PHONE_STEPS, range);
    expect(steps).toHaveLength(cards);
    expect(steps[0].start).toBe(start);
    expect(steps.at(-1)).toMatchObject({ end: TODAY, total: 1600 });
    expect(climb).toMatchObject({ gain, cardsShow: 'gain', change: { way: 'same' } });
    expect(steps.reduce((sum, step) => sum + step.gain, 0)).toBe(gain);
  });

  it('is not compared with days before the first Ace', () => {
    const month = (age: number) => readClimb(everyDay(repeat(age, 2)), PHONE_STEPS, 'month').change;
    expect(month(59)).toBeNull();
    expect(month(60)).toEqual({ way: 'same', by: 0 });
    expect(readClimb(everyDay(repeat(400, 2)), PHONE_STEPS, 'year').change).toBeNull();
  });

  it('compares its months, but not its single days', () => {
    const history = everyDay([...repeat(770, 2), ...repeat(30, 1)]);
    const november = readClimb(history, PHONE_STEPS, 'year');
    expect(stepChange(november, 10, history.firstAceOn)).toMatchObject({ way: 'down' });
    const month = readClimb(history, PHONE_STEPS, 'month');
    expect(stepChange(month, 5, history.firstAceOn)).toBeNull();
  });

  it('leaves the whole climb without a comparison, because it only grows', () => {
    expect(readClimb(everyDay(repeat(90, 2)), PHONE_STEPS)).toMatchObject({ change: null, cardsShow: 'total' });
  });
});

describe('a step beside the one before it', () => {
  const history = everyDay([...repeat(28, 1), ...repeat(28, 2), ...repeat(28, 0)], { cardsStarted: 900 });
  const climb = readClimb(history, PHONE_STEPS);
  const changeAt = (index: number) => stepChange(climb, index, history.firstAceOn);

  it('goes up and down', () => {
    expect(climb.steps.map(({ gain }) => gain)).toEqual([11, 14, 25, 28, 6, 0, 0]);
    expect(changeAt(2)).toEqual({ way: 'up', by: 11 });
    expect(changeAt(4)).toEqual({ way: 'down', by: 22 });
  });

  it('has nothing to compare for the first, after a short first, for the unfinished one and between two empty ones', () => {
    expect(changeAt(0)).toBeNull();
    expect(changeAt(1), 'the first step began before the first Ace').toBeNull();
    expect(changeAt(climb.steps.length - 1)).toBeNull();
    const longer = everyDay([...repeat(28, 1), ...repeat(56, 0)], { aces: 28, cardsStarted: 900 });
    const steps = readClimb(longer, PHONE_STEPS);
    expect(stepChange(steps, steps.steps.length - 2, longer.firstAceOn)).toBeNull();
  });

  it('has nothing to compare while the learner is new', () => {
    const fresh = everyDay([1, 3, 2, 4]);
    expect(stepChange(readClimb(fresh, PHONE_STEPS), 2, fresh.firstAceOn)).toBeNull();
  });

  it('shows no drop for the date when the cards ran out', () => {
    const finished = [...repeat(70, 5), ...repeat(35, 0)];
    const dropAt = (cardsStarted: number) => {
      const past = everyDay(finished, { cardsStarted });
      const row = readClimb(past, PHONE_STEPS);
      const last = row.steps.findLastIndex(({ gain }) => gain > 0);
      return [last, last + 1].map((index) => stepChange(row, index, past.firstAceOn)?.way ?? null);
    };
    expect(dropAt(350)).toEqual([null, null]);
    expect(dropAt(900)).toEqual(['down', 'down']);
  });

  it('never judges the cards a learner starts', () => {
    const before = everyDay([0, 0, 0]);
    expect(stepChange(readClimb(before, PHONE_STEPS), 1, null)).toBeNull();
  });
});
