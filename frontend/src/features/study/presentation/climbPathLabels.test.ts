import { describe, expect, it } from 'vitest';
import { readClimb, type ClimbRange, type PastExam } from '../application/climb';
import { placePathLabels } from './climbPathLabels';
import { climbRowLayout, mostSteps } from './climbRowGeometry';

const TODAY = '2026-12-16';
const phone = { width: 358, rem: 16, isInTallWindow: false };
const desktop = { width: 1000, rem: 16, isInTallWindow: true };

function daysAgo(days: number) {
  return new Date(Date.parse(TODAY) - days * 86_400_000).toISOString().slice(0, 10);
}

/** 100 days with 4 Aces each. A phone shows them in steps of 2 weeks, a desktop in weeks. */
function labelsOf(exams: readonly PastExam[], space = phone, chosen: number | null = null, range: ClimbRange = 'all') {
  const days = Array.from({ length: 100 }, (_, index) => ({
    day: daysAgo(99 - index),
    ratings: 10,
    goodOrEasy: 8,
    newCards: 10,
    newAces: 4,
  }));
  const history = { today: TODAY, aces: 400, cardsStarted: 1000, firstAceOn: days[0].day, days, exams };
  const climb = readClimb(history, mostSteps(space, false), range);
  const centers = climbRowLayout(climb, chosen, space).cards.map(({ center }) => center);
  return { centers, ...placePathLabels(climb, { today: TODAY, chosen, centers, space }) };
}

const midterm = { name: 'Midterm in Anatomy', date: daysAgo(40) };
const textsOf = (labels: readonly { text: string }[]) => labels.map(({ text }) => text);

it('tags today, or the shown date with today still named', () => {
  const now = labelsOf([]);
  expect(now.tag.text).toBe('Today');
  expect(textsOf(now.dates)).toEqual(['Sep']);
  const past = labelsOf([], phone, 3);
  expect(past.tag.text).toBe('Oct 19');
  expect(textsOf(past.dates)).toEqual(['Today', 'Sep']);
  expect(textsOf(labelsOf([], phone, 0).dates), 'the tag takes the place of the first date').toEqual(['Today']);
});

it('names each month once on a wide row', () => {
  const { dates } = labelsOf([], desktop);
  expect(textsOf(dates)).toEqual(['Sep', 'Oct', 'Nov', 'Dec']);
});

it('names every day of a week, and the Mondays of a month where the row is wide', () => {
  expect(textsOf(labelsOf([], phone, null, 'week').dates)).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon']);
  expect(textsOf(labelsOf([], desktop, null, 'week').dates)).toEqual(['Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue']);
  expect(textsOf(labelsOf([], phone, null, 'month').dates)).toEqual(['Nov 17']);
  expect(textsOf(labelsOf([], desktop, null, 'month').dates)).toEqual([
    'Nov 17',
    'Nov 23',
    'Nov 30',
    'Dec 7',
    'Dec 14',
  ]);
});

describe('an exam', () => {
  it('has a mark under its card, and a name where the row is wide', () => {
    const { exams, examNames, centers } = labelsOf([midterm]);
    expect(exams).toHaveLength(1);
    expect(centers).toContain(exams[0].center);
    expect(examNames).toEqual([]);
    expect(textsOf(labelsOf([midterm], desktop).examNames)).toEqual(['Midterm in Anatomy']);
  });

  it('moves beside a tag that would cover its mark', () => {
    const { exams, tag, centers } = labelsOf([{ name: 'Final', date: daysAgo(5) }]);
    expect(exams).toHaveLength(1);
    expect(centers).not.toContain(exams[0].center);
    expect(exams[0].center).toBeLessThan(tag.center - tag.width / 2);
  });

  it('leaves its mark out while its own card is shown, because the words above name it', () => {
    expect(labelsOf([{ name: 'Quiz', date: TODAY }]).exams).toEqual([]);
  });

  it('keeps its mark when the first date needs the same room', () => {
    const { exams, dates } = labelsOf([{ name: 'Quiz', date: daysAgo(95) }]);
    expect(exams).toHaveLength(1);
    expect(dates).toEqual([]);
  });

  it('shortens a long name and counts the others of its step', () => {
    const long = { name: 'Medical-Surgical Nursing 2 practicum', date: daysAgo(40) };
    expect(textsOf(labelsOf([long, midterm], desktop).examNames)).toEqual(['Medical-Surgical Nursi… +1']);
  });

  it('writes its name on the left when there is no room on the right', () => {
    const { examNames } = labelsOf([{ name: 'Pharmacology final', date: daysAgo(9) }], desktop);
    expect(examNames).toMatchObject([{ textAnchor: 'end' }]);
  });
});
