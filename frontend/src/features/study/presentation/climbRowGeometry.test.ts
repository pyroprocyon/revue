import { describe, expect, it } from 'vitest';
import { climbMemory, daysAgo } from '../../../test/climbMemory';
import { isStartingClimb, readClimb, type ClimbHistory, type ClimbRange } from '../application/climb';
import { climbRowLayout, mostBars, nearestBar, rowSpace, type RowSpace } from './climbRowGeometry';

const TODAY = '2026-12-16';
const spaces = {
  'small phone': rowSpace({ width: 288, rem: 16 }, false),
  phone: rowSpace({ width: 358, rem: 16 }, false),
  'phone with large text': rowSpace({ width: 350, rem: 32 }, false),
  'small tablet': rowSpace({ width: 680, rem: 16 }, true),
  tablet: rowSpace({ width: 964, rem: 16 }, true),
  laptop: rowSpace({ width: 1000, rem: 16 }, false),
} satisfies Record<string, RowSpace>;

type MadeUp = Parameters<typeof climbMemory>[0];

function layoutOf(
  made: Omit<MadeUp, 'today'>,
  space: RowSpace,
  {
    chosen = null,
    range = 'all',
    examDays = [],
    hasAce = true,
  }: Partial<{
    chosen: number | null;
    range: ClimbRange;
    examDays: readonly number[];
    hasAce: boolean;
  }> = {},
) {
  const history: ClimbHistory = {
    memory: climbMemory({ today: TODAY, ...made }),
    milestones: hasAce ? [{ aces: 1, reachedOn: TODAY }] : [],
    exams: examDays.map((days) => ({ name: 'Quiz', date: daysAgo(TODAY, days) })),
  };
  const climb = readClimb(
    history,
    mostBars(space, { isStarting: isStartingClimb(history), started: history.memory.today.started }),
    range,
  );
  return { climb, row: climbRowLayout(climb, chosen, space) };
}

const histories: Record<string, Omit<MadeUp, 'today'>> = {
  'the first day': { days: 1, started: 10 },
  'four days': { days: 4, started: 20, fading: 3 },
  'a semester': { days: 136, started: 620, fading: 64 },
  'a day with every card fading': { days: 136, started: 620, fading: 620 },
  'four busy years': { days: 1460, started: 8919, fading: 114 },
  'a thousand cards': { days: 300, started: 1030, fading: 20 },
};

describe.each(Object.entries(spaces))('on a %s', (_, space) => {
  it.each(Object.entries(histories))('every bar of %s stands apart, inside the row and on its floor', (_name, made) => {
    const { row, climb } = layoutOf(made, space);
    row.bars.forEach((bar, index) => {
      expect(bar.left).toBeGreaterThan(0);
      expect(bar.left + row.barWidth).toBeLessThan(space.width);
      if (index > 0) expect(bar.left).toBeGreaterThan(row.bars[index - 1].left + row.barWidth);
      expect(bar.safeTop + bar.safeHeight).toBeCloseTo(row.floor);
      expect(bar.fadingHeight > 0, 'a fading card always shows').toBe(climb.bars[index].fading > 0);
    });
    expect(Math.min(...row.bars.map(({ fadingTop }) => fadingTop))).toBeGreaterThan(0);
    expect(row.counts.at(-1)!.above, 'today keeps its number').not.toBeNull();
  });

  it.each(['week', 'month', 'year'] as const)('exam marks of a %s never touch', (range) => {
    const { row } = layoutOf({ days: 400, fading: 9 }, space, {
      range,
      examDays: Array.from({ length: 360 }, (_unused, days) => days),
    });
    const centers = row.examMarks.map(({ x }) => x).toSorted((one, other) => one - other);
    expect(centers.length).toBeGreaterThan(2);
    centers.slice(1).forEach((x, index) => {
      expect(x - centers[index]).toBeGreaterThan(2 * row.examMarkRadius);
    });
  });

  it('numbers inside bars clear the marks at their foot', () => {
    const { row, climb } = layoutOf({ days: 136, fading: 64 }, space, { examDays: [0, 20, 40, 60, 80, 100] });
    row.counts.forEach(({ inside }, index) => {
      const mark = row.examMarks.find((placed) => placed.index === index);
      if (inside && mark && climb.bars[index].exams.length > 0)
        expect(inside.y).toBeLessThan(mark.y - row.examMarkRadius);
    });
  });
});

it('bars of a longer time are as tall as their started cards, whatever faded', () => {
  const { row, climb } = layoutOf({ days: 136, started: 620, fading: 310 }, spaces.phone);
  const today = row.bars.at(-1)!;
  expect(today.safeHeight + today.fadingHeight).toBeCloseTo(row.reach);
  expect(today.fadingHeight).toBeCloseTo(row.reach / 2);
  const middle = Math.floor(climb.bars.length / 2);
  const { safeHeight, fadingHeight } = row.bars[middle];
  expect(safeHeight + fadingHeight).toBeCloseTo((row.reach * climb.bars[middle].started) / 620);
});

it('prints the fading cards over every bar of a week, and elsewhere only over today’s and the open one', () => {
  const made = { days: 136, started: 620, fading: 64 };
  const above = (range: ClimbRange, chosen: number | null = null) =>
    layoutOf(made, spaces.phone, { range, chosen }).row.counts.flatMap((count, index) =>
      count.above ? [[index, count.above.text]] : [],
    );
  expect(above('week')).toHaveLength(7);
  expect(above('month')).toEqual([[9, '64']]);
  expect(above('month', 4)).toEqual([[4, expect.any(String)]]);
  expect(above('week', 2), 'an open bar stands alone').toHaveLength(1);
});

it('puts a number without a fading card over today’s bar, not in it', () => {
  const { row } = layoutOf({ days: 1, started: 10 }, spaces.phone);
  expect(row.counts[0]).toMatchObject({ inside: null, above: { text: '10' } });
});

it('leaves room ahead only for a new learner or one without an Ace', () => {
  const rightOf = (days: number, hasAce: boolean) => {
    const { row } = layoutOf({ days }, spaces.phone, { hasAce });
    return { right: row.bars.at(-1)!.left + row.barWidth, firstAceAhead: row.firstAceAhead };
  };
  expect(rightOf(5, true).right).toBeLessThan(300);
  expect(rightOf(5, true).firstAceAhead).toBeNull();
  const slow = rightOf(40, false);
  expect(slow.right).toBeLessThan(slow.firstAceAhead! - 20);
  expect(rightOf(40, true).right).toBeCloseTo(358 - 14);
});

it('gives a wide card’s row the room beside the words', () => {
  expect(spaces.laptop).toMatchObject({ isBesideWords: true, width: 1000 - 280 });
  expect(rowSpace({ width: 639, rem: 16 }, false)).toMatchObject({ isBesideWords: false, width: 639 });
});

it('fits fewer bars when the text is large', () => {
  const semester = { isStarting: false, started: 620 };
  expect(mostBars(spaces.phone, semester)).toBe(11);
  expect(mostBars(spaces['phone with large text'], semester)).toBe(5);
});

it.each(['small tablet', 'tablet', 'laptop'] as const)(
  'keeps the numbers of a whole climb easy to read on a %s',
  (name) => {
    for (const made of [histories['a semester'], histories['a thousand cards'], histories['four busy years']]) {
      const sizes = layoutOf(made, spaces[name]).row.counts.flatMap(({ inside }) => (inside ? [inside.size] : []));
      expect(sizes.length).toBeGreaterThan(3);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(12);
    }
  },
);

it('finds the bar under a finger', () => {
  expect(nearestBar([10, 50, 90], 0)).toBe(0);
  expect(nearestBar([10, 50, 90], 69)).toBe(1);
  expect(nearestBar([10, 50, 90], 400)).toBe(2);
});
