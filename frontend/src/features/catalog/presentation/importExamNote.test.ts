import { describe, expect, it } from 'vitest';
import type { NearestExamDay } from '../../../shared/product/nearestExamDay';
import { importExamNote } from './importExamNote';

const quizTomorrow: NearestExamDay = {
  date: '2026-12-18',
  daysLeft: 1,
  exams: 0,
  quizzes: 1,
  waiting: 15,
  startable: 10,
};

function note(change: Partial<NearestExamDay>) {
  return importExamNote({ ...quizTomorrow, ...change });
}

describe('the exam note in the import preview', () => {
  it('names tomorrow’s quiz and warns that cards started this late get one or two reviews', () => {
    expect(importExamNote(quizTomorrow)).toEqual({
      count: '10 new cards',
      rest: 'fit before tomorrow’s quiz',
      detail: 'Only 1–2 reviews each · 15 waiting',
    });
  });

  it('warns about late starts up to three days before, and names the weekday within a week', () => {
    expect(note({ date: '2026-12-20', daysLeft: 3, exams: 1, quizzes: 0 })).toMatchObject({
      rest: 'fit before Sunday’s exam',
      detail: 'Only 1–2 reviews each · 15 waiting',
    });
    expect(note({ date: '2026-12-21', daysLeft: 4, exams: 1, quizzes: 0 })).toMatchObject({
      rest: 'fit before Monday’s exam',
      detail: '15 already waiting',
    });
  });

  it('names the date from a week away, without the year', () => {
    expect(note({ date: '2026-12-24', daysLeft: 7 }).rest).toBe('fit before the Dec 24 quiz');
    expect(note({ date: '2027-01-12', daysLeft: 26, startable: 260 }).rest).toBe('fit before the Jan 12 quiz');
  });

  it('groups the digits of large counts', () => {
    expect(note({ date: '2027-12-01', daysLeft: 348, startable: 3480, waiting: 1250 })).toMatchObject({
      count: '3,480 new cards',
      detail: '1,250 already waiting',
    });
  });

  it('counts tests of one kind, and lets an exam outrank a quiz on the same day', () => {
    expect(note({ exams: 0, quizzes: 2 }).rest).toBe('fit before tomorrow’s quizzes');
    expect(note({ exams: 1, quizzes: 1 }).rest).toBe('fit before tomorrow’s exam');
    expect(note({ exams: 2, quizzes: 1 }).rest).toBe('fit before tomorrow’s exams');
  });

  it('says when no new card fits, without a warning about reviews', () => {
    expect(note({ startable: 0 })).toEqual({
      count: 'No new cards',
      rest: 'fit before tomorrow’s quiz',
      detail: '15 already waiting',
    });
  });

  it('speaks of one card, and drops the waiting count when none wait', () => {
    expect(note({ startable: 1, waiting: 0 })).toEqual({
      count: '1 new card',
      rest: 'fits before tomorrow’s quiz',
      detail: 'Only 1–2 reviews',
    });
    expect(note({ daysLeft: 9, date: '2026-12-26', waiting: 0 }).detail).toBeNull();
  });
});
