import { describe, expect, it } from 'vitest';
import type { Exam, ExamChoice } from '../application/exams';
import { dueTodayText, pauseNotice, stayingText } from './pausePresentation';

const deck = (title: string): ExamChoice => ({ id: title, title, savedReviewer: false, paused: false, hasCards: true });
const biology = deck('Cell Biology');
const genetics = deck('Genetics');
const chemistry = deck('Chemistry');
const finals = { name: 'Finals' } as Exam;
const quiz = { name: 'Ethics quiz' } as Exam;

describe('the cards due today', () => {
  it('counts only the decks it is given', () => {
    const due = new Map([
      ['Cell Biology', 1],
      ['Genetics', 1_200],
      ['Chemistry', 0],
    ]);
    expect(dueTodayText([biology], due)).toBe('1 card due today');
    expect(dueTodayText([genetics], due)).toBe('1,200 cards due today');
    expect(dueTodayText([chemistry], due)).toBe('No cards due today');
    expect(dueTodayText([biology, chemistry], due)).toBe('2 decks have 1 card due today');
    expect(dueTodayText([chemistry, deck('Unlisted')], due)).toBe('2 decks with no cards due today');
  });
});

describe('the notice', () => {
  it('names one deck and counts several', () => {
    expect(pauseNotice([biology, genetics], [biology])).toEqual({
      title: 'Cell Biology paused.',
      detail: 'You can resume it in Library.',
    });
    expect(pauseNotice([biology, genetics], [biology, genetics])).toEqual({
      title: '2 decks paused.',
      detail: 'You can resume them in Library.',
    });
    expect(pauseNotice([biology], [])).toEqual({
      title: 'Cell Biology stays in Today.',
      detail: 'You can pause it from Quizzes and exams.',
    });
    expect(pauseNotice([biology, genetics], []).title).toBe('Both decks stay in Today.');
    expect(pauseNotice([biology, genetics, chemistry], []).title).toBe('All 3 decks stay in Today.');
  });
});

describe('the decks that stay for a later test', () => {
  it('names up to three decks and one test', () => {
    expect(stayingText([biology], [finals])).toBe('Cell Biology stays in Today for Finals.');
    expect(stayingText([biology, genetics], [quiz, finals])).toBe(
      'Cell Biology and Genetics stay in Today for later tests.',
    );
    expect(stayingText([biology, genetics, chemistry, deck('Physics'), deck('Ethics')], [finals])).toBe(
      'Cell Biology, Genetics, Chemistry, and 2 more stay in Today for Finals.',
    );
  });
});
