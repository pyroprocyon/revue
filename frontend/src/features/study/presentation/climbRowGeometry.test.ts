import { describe, expect, it } from 'vitest';
import { readClimb, type ClimbHistory, type ClimbRange } from '../application/climb';
import { climbRowLayout, isWideRow, mostSteps, nearestCard, type RowSpace } from './climbRowGeometry';

const TODAY = '2026-12-16';
const spaces = {
  'small phone': { width: 288, rem: 16, isInTallWindow: false },
  phone: { width: 358, rem: 16, isInTallWindow: false },
  'phone with large text': { width: 350, rem: 20, isInTallWindow: false },
  tablet: { width: 680, rem: 16, isInTallWindow: true },
  laptop: { width: 1000, rem: 16, isInTallWindow: false },
} satisfies Record<string, RowSpace>;

/** `newAces` for each day, ending today. */
function historyOf(newAces: readonly number[]): ClimbHistory {
  const days = newAces.map((aces, index) => ({
    day: new Date(Date.parse(TODAY) - (newAces.length - 1 - index) * 86_400_000).toISOString().slice(0, 10),
    ratings: 10,
    goodOrEasy: 8,
    newCards: 10,
    newAces: aces,
  }));
  const aces = newAces.reduce((sum, count) => sum + count, 0);
  return {
    today: TODAY,
    aces,
    cardsStarted: 10 * days.length,
    firstAceOn: days.find((day) => day.newAces > 0)?.day ?? null,
    days,
    exams: [],
  };
}

const histories: Record<string, readonly number[]> = {
  'first day': [0],
  'four days': [0, 0, 0, 0],
  '24 Aces in 12 days': Array.from({ length: 12 }, () => 2),
  semester: Array.from({ length: 136 }, () => 4),
  'most Aces on the first day': [900, ...Array.from({ length: 135 }, () => 1)],
  'four busy years': Array.from({ length: 1460 }, () => 75),
};

function layoutOf(aces: readonly number[], space: RowSpace, chosen: number | null = null) {
  const history = historyOf(aces);
  const isFresh = readClimb(history, 5).isFresh;
  const climb = readClimb(history, mostSteps(space, isFresh));
  return { climb, row: climbRowLayout(climb, chosen, space) };
}

describe.each(Object.entries(spaces))('on a %s', (_, space) => {
  it.each(Object.entries(histories))('every card of %s stands inside the row and rises', (_name, aces) => {
    const { row } = layoutOf(aces, space);
    const all = [...row.cards, ...row.outlines];
    all.forEach(({ left, height }, index) => {
      expect(left).toBeGreaterThan(0);
      expect(left + row.cardWidth).toBeLessThan(space.width);
      if (index > 0) {
        expect(left, 'cards never touch').toBeGreaterThan(all[index - 1].left + row.cardWidth);
        expect(height).toBeGreaterThanOrEqual(all[index - 1].height);
      }
    });
    expect(row.counts[0], 'today keeps its number').toMatchObject({ index: row.cards.length - 1, role: 'shown' });
    const underWords = all.filter(({ left }) => left < (isWideRow(space) ? 440 : 124));
    expect(Math.min(...underWords.map(({ top }) => top)), 'no card reaches the words over the row').toBeGreaterThan(0);
  });
});

describe.each(Object.entries(spaces))('a range on a %s', (_, space) => {
  it.each(['week', 'month', 'year'] as const)('keeps every card and number of a %s apart and inside', (range) => {
    const uneven = Array.from({ length: 800 }, (_unused, index) => (index % 7 === 3 ? 0 : 5 + ((index + 1) % 4) * 3));
    const climb = readClimb(historyOf(uneven), mostSteps(space, false), range);
    const { cards, cardWidth, counts } = climbRowLayout(climb, null, space);
    cards.forEach(({ left, height }, index) => {
      expect(left).toBeGreaterThan(0);
      expect(left + cardWidth).toBeLessThan(space.width);
      if (index > 0) expect(left).toBeGreaterThan(cards[index - 1].left + cardWidth);
      expect(height > 0, 'a day without an Ace has no card').toBe(climb.steps[index].gain > 0);
    });
    const underWords = cards.filter(({ left }) => left < (isWideRow(space) ? 440 : 124));
    expect(Math.min(...underWords.map(({ top }) => top))).toBeGreaterThan(0);
    const best = Math.max(...climb.steps.map(({ gain }) => gain));
    if (range === 'month') expect(counts.map(({ count }) => count)).toEqual([climb.steps.at(-1)!.gain, best]);
  });

  it('draws nothing for a week without an Ace', () => {
    const quiet = [...Array.from({ length: 60 }, () => 3), ...Array.from({ length: 20 }, () => 0)];
    const climb = readClimb(historyOf(quiet), mostSteps(space, false), 'week');
    const { cards, counts } = climbRowLayout(climb, null, space);
    expect(cards.map(({ height }) => height)).toEqual(Array.from({ length: 7 }, () => 0));
    expect(counts).toEqual([]);
  });
});

it('raises the latest card with the share of the goal it has reached', () => {
  const heightAt = (aces: number) => layoutOf([aces], spaces.phone).row.cards[0].height;
  expect(heightAt(1)).toBeLessThan(heightAt(10));
  expect(heightAt(24), 'a high one leaves room for the name of the row').toBeCloseTo(heightAt(20));
});

it('raises the later cards beside the words of a wide row, and higher in a tall window', () => {
  const tallest = (space: RowSpace) => layoutOf(histories.semester, space).row.cards.at(-1)!;
  expect(tallest(spaces.phone).top).toBeGreaterThan(0);
  expect(tallest(spaces.laptop).top, 'above the row itself').toBeLessThan(0);
  expect(tallest({ ...spaces.laptop, isInTallWindow: true }).height).toBeGreaterThan(tallest(spaces.laptop).height);
  expect(tallest({ ...spaces.phone, isInTallWindow: true })).toEqual(tallest(spaces.phone));
});

it('moves the name of the row down to a new learner’s short cards', () => {
  for (const space of [spaces.phone, spaces.tablet]) {
    const { rowNameDown, counts } = layoutOf([1], space).row;
    expect(rowNameDown).toBeGreaterThan(0);
    expect(rowNameDown, 'over the number of today').toBeLessThanOrEqual(counts[0].top - 8 - counts[0].size);
  }
  expect(layoutOf(histories.semester, spaces.phone).row.rowNameDown).toBe(0);
});

describe('the numbers', () => {
  const countsOf = (aces: readonly number[], space: RowSpace, chosen: number | null = null) =>
    layoutOf(aces, space, chosen).row.counts;

  it('leave out one that repeats, but never the chosen one', () => {
    const quietWeeks = [30, ...Array.from({ length: 69 }, () => 0), 1];
    expect(countsOf(quietWeeks, spaces.phone)).toHaveLength(2);
    expect(countsOf(quietWeeks, spaces.phone, 4)[0]).toMatchObject({ index: 4, role: 'shown', text: '30' });
  });

  it('never touch each other', () => {
    for (const space of Object.values(spaces)) {
      const { cards } = layoutOf(histories['four busy years'], space).row;
      for (const chosen of [null, ...cards.keys()]) {
        const counts = countsOf(histories['four busy years'], space, chosen === cards.length - 1 ? null : chosen);
        const boxes = counts.map(({ x, width, top, size }) => ({
          left: x - width / 2,
          right: x + width / 2,
          top: top - size * 0.97,
          bottom: top + size * 0.24,
        }));
        const touching = boxes.filter((box, index) =>
          boxes
            .slice(index + 1)
            .some(
              (other) =>
                box.left < other.right && other.left < box.right && box.top < other.bottom && other.top < box.bottom,
            ),
        );
        expect(touching).toEqual([]);
      }
    }
  });

  it('are written in full only on the shown card of a wide row', () => {
    const years = histories['four busy years'];
    expect(countsOf(years, spaces['small phone'])[0].text).toBe('109k');
    expect(countsOf(years, spaces.tablet)[0].text).toBe('109,500');
    const past = countsOf(years, spaces.tablet, 5);
    expect(past.filter(({ text }) => text.includes(','))).toMatchObject([{ index: 5 }]);
  });
});

describe('the exam marks', () => {
  const PATH_RING_TOP_PX = 11;
  const daysAgo = (days: number) => new Date(Date.parse(TODAY) - days * 86_400_000).toISOString().slice(0, 10);

  type Shown = Readonly<{ space?: RowSpace; range?: ClimbRange; chosen?: number | null; aces?: readonly number[] }>;

  function marked(
    examsDaysAgo: readonly number[],
    { space = spaces.phone, range = 'all', chosen = null, aces = histories.semester }: Shown = {},
  ) {
    const exams = examsDaysAgo.map((days) => ({ name: 'Midterm', date: daysAgo(days) }));
    const history = { ...historyOf(aces), exams };
    const climb = readClimb(history, mostSteps(space, readClimb(history, 5).isFresh), range);
    return { climb, row: climbRowLayout(climb, chosen, space) };
  }

  it('stand in the cards of their dates, whichever date is shown', () => {
    const latest = marked([40, 2]).climb.steps.length - 1;
    for (const chosen of [null, ...Array.from({ length: latest }, (_, index) => index)]) {
      const { climb, row } = marked([40, 2], { chosen });
      const withExams = climb.steps.flatMap(({ exams }, index) => (exams.length > 0 ? [index] : []));
      expect(row.examMarks.map(({ index }) => index).toSorted((one, other) => one - other)).toEqual(withExams);
      for (const { index, x, y } of row.examMarks) {
        expect(x).toBeCloseTo(row.cards[index].center);
        expect(y - row.examMarkRadius).toBeGreaterThan(row.cards[index].top);
      }
    }
  });

  it('stand on a card too short to hold one, under its number', () => {
    const { row } = marked([135]);
    const [{ y }] = row.examMarks;
    expect(y + row.examMarkRadius).toBeLessThan(row.cards[0].top);
    expect(row.counts.find(({ index }) => index === 0)!.top).toBeLessThanOrEqual(y - row.examMarkRadius);
  });

  it('stand over the path on a day without an Ace', () => {
    const { row } = marked([1], { range: 'week', aces: [...histories.semester, 0, 4] });
    expect(row.cards[5].height).toBe(0);
    expect(row.examMarks).toMatchObject([{ index: 5 }]);
  });

  it.each(Object.entries(spaces))('never touch a number, the path or each other on a %s', (_, space) => {
    const uneven = Array.from({ length: 800 }, (_unused, index) => (index % 7 === 3 ? 0 : 5 + ((index + 1) % 4) * 3));
    const exams = [0, 1, 2, 3, 4, 12, 13, 40, 41, 70, 200, 201, 230, 500];
    for (const range of ['week', 'month', 'year', 'all'] as const) {
      const steps = marked(exams, { space, range, aces: uneven }).climb.steps.length;
      for (const chosen of [null, ...Array.from({ length: steps - 1 }, (_unused, index) => index)]) {
        const { climb, row } = marked(exams, { space, range, chosen, aces: uneven });
        const radius = row.examMarkRadius;
        const marks = row.examMarks.map(({ x, y }) => ({
          left: x - radius,
          right: x + radius,
          top: y - radius,
          bottom: y + radius,
        }));
        const numbers = row.counts.map(({ x, width, top, size }) => ({
          left: x - width / 2,
          right: x + width / 2,
          top: top - 8 - size * 0.73,
          bottom: top - 8,
        }));
        const touching = marks.filter((mark, index) =>
          [...marks.slice(index + 1), ...numbers].some(
            (other) =>
              mark.left < other.right && other.left < mark.right && mark.top < other.bottom && other.top < mark.bottom,
          ),
        );
        const context = `${range}, ${chosen}`;
        expect(touching, context).toEqual([]);
        for (const { left, right, bottom } of marks) {
          expect(left, context).toBeGreaterThan(0);
          expect(right, context).toBeLessThan(space.width);
          expect(bottom, context).toBeLessThan(row.floor - PATH_RING_TOP_PX);
        }
        const shown = climb.steps[chosen ?? steps - 1];
        if (range !== 'month' && shown.exams.length > 0)
          expect(
            row.examMarks.map(({ index }) => index),
            context,
          ).toContain(chosen ?? steps - 1);
      }
    }
  });
});

it('finds the card nearest to a finger, also past the ends', () => {
  const centers = [20, 60, 100];
  expect([-5, 41, 79, 400].map((x) => nearestCard(centers, x))).toEqual([0, 1, 1, 2]);
});
