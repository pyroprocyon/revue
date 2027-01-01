import { expect, it } from 'vitest';
import { climbMemory, daysAgo } from '../../../test/climbMemory';
import { readClimb, type ClimbRange } from '../application/climb';
import { placePathLabels } from './climbPathLabels';
import { climbRowLayout, mostBars, rowSpace } from './climbRowGeometry';

const TODAY = '2026-12-16';
const phone = rowSpace({ width: 358, rem: 16 }, false);
const desktop = rowSpace({ width: 1280, rem: 16 }, true);

type Options = Readonly<{ space?: typeof phone; chosen?: number | null; range?: ClimbRange; days?: number }>;

/** 100 days, which a phone shows in bars of 2 weeks and a desktop in weeks. */
function labelsOf({ space = phone, chosen = null, range = 'all', days = 100 }: Options = {}, hasAce = true) {
  const milestones = hasAce ? [{ aces: 1, reachedOn: daysAgo(TODAY, 0) }] : [];
  const history = { memory: climbMemory({ today: TODAY, days }), milestones, exams: [] };
  const climb = readClimb(history, mostBars(space, { isStarting: !hasAce, started: 620 }), range);
  const centers = climbRowLayout(climb, chosen, space).bars.map(({ center }) => center);
  return placePathLabels(climb, { today: TODAY, chosen, centers, space });
}

const textsOf = (labels: readonly { text: string }[]) => labels.map(({ text }) => text);

it('tags today, or the shown date with today still named', () => {
  const now = labelsOf();
  expect(now.tag.text).toBe('Today');
  expect(textsOf(now.dates)).toEqual(['Sep']);
  const past = labelsOf({ chosen: 3 });
  expect(past.tag.text).toBe('Oct 19');
  expect(textsOf(past.dates)).toEqual(['Today', 'Sep']);
  expect(textsOf(labelsOf({ chosen: 0 }).dates), 'the tag takes the place of the first date').toEqual(['Today']);
});

it('names each month once on a wide row', () => {
  expect(textsOf(labelsOf({ space: desktop }).dates)).toEqual(['Sep', 'Oct', 'Nov', 'Dec']);
});

it('names every day of a week, and the first day of a month where the row is narrow', () => {
  expect(textsOf(labelsOf({ range: 'week' }).dates)).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
  expect(textsOf(labelsOf({ range: 'week', space: desktop }).dates)).toHaveLength(6);
  expect(textsOf(labelsOf({ range: 'month' }).dates)).toEqual(['Nov 17']);
  expect(textsOf(labelsOf({ range: 'month', space: desktop }).dates)).toEqual(
    expect.arrayContaining(['Nov 17', 'Nov 20', 'Dec 11']),
  );
});

it('names the first Ace ahead, unless it would touch the tag of a shown date', () => {
  expect(labelsOf({ days: 5 }, false).firstAceAhead?.text).toBe('First Ace');
  expect(labelsOf({ days: 5 }).firstAceAhead).toBeNull();
  const largeText = rowSpace({ width: 358, rem: 32 }, false);
  expect(labelsOf({ days: 5, space: largeText }, false).firstAceAhead).toBeNull();
});

it('keeps the name of the first Ace beside nine daily bars on a small tablet', () => {
  const tablet = rowSpace({ width: 688, rem: 16 }, true);
  expect(labelsOf({ days: 9, space: tablet }, false).firstAceAhead?.text).toBe('First Ace');
});
