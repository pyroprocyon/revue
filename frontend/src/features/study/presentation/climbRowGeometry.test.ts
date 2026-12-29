import { describe, expect, it } from 'vitest';
import { readClimb, type ClimbHistory } from '../application/climb';
import { climbRowLayout, mostSteps, nearestCard, placeRowNames, type RowSpace } from './climbRowGeometry';

const TODAY = '2026-12-16';
const spaces: Record<string, RowSpace> = {
  'small phone': { width: 288, rem: 16 },
  phone: { width: 358, rem: 16 },
  'phone with large text': { width: 350, rem: 20 },
  tablet: { width: 680, rem: 16 },
  desktop: { width: 1000, rem: 16 },
};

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
    expect(row.cards.at(-1)!.count, 'today keeps its number').not.toBeNull();
    const underTheName = row.cards.every(({ height }) => height < row.floor);
    expect(underTheName, 'no card reaches the name of the row').toBe(true);
  });
});

it('raises the latest card with the share of the goal it has reached', () => {
  const heightAt = (aces: number) => layoutOf([aces], spaces.phone).row.cards[0].height;
  expect(heightAt(1)).toBeLessThan(heightAt(10));
  expect(heightAt(24), 'a high one leaves room for the name of the row').toBeCloseTo(heightAt(20));
});

it('leaves out a number that repeats or would touch a larger one, but never the chosen one', () => {
  const quietWeeks = [30, ...Array.from({ length: 69 }, () => 0), 1];
  const shown = (chosen: number | null) =>
    layoutOf(quietWeeks, spaces.phone, chosen).row.cards.map((card) => card.count);
  expect(shown(null).filter(Boolean)).toHaveLength(2);
  expect(shown(4)[4]).toBe('30');
  const crowded = layoutOf(histories['four busy years'], spaces['small phone']).row.cards;
  expect(crowded.at(-1)!.count).toBe('109k');
});

it('writes a full number only on the shown card of a wide row, and nothing touches it', () => {
  const countsFor = (chosen: number | null) => {
    const { cards } = layoutOf(histories['four busy years'], spaces.tablet, chosen).row;
    return cards.map(({ count }) => count);
  };
  expect(countsFor(null).at(-1)).toBe('109,500');
  const before = countsFor(null).length - 2;
  expect(countsFor(before)[before]).toMatch(/^\d{2,3},\d{3}$/);
  expect(countsFor(before).filter((count) => count?.includes(','))).toHaveLength(1);
});

it('always names today, and the first card of each month', () => {
  const { climb, row } = layoutOf(histories.semester, spaces.phone);
  const centers = row.cards.map(({ center }) => center);
  const names = placeRowNames(climb, TODAY, centers, spaces.phone).map(({ name }) => name);
  expect(names[0]).toBe('Today');
  expect(new Set(names).size).toBe(names.length);
  expect(names).toContain('Oct');
});

it('finds the card nearest to a finger, also past the ends', () => {
  const centers = [20, 60, 100];
  expect([-5, 41, 79, 400].map((x) => nearestCard(centers, x))).toEqual([0, 1, 1, 2]);
});
