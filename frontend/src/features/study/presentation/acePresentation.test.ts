import { describe, expect, it } from 'vitest';
import { jokerStoryText, shortQuestion } from './acePresentation';

const words = (count: number) => Array.from({ length: count }, () => 'word').join(' ');

describe('shortQuestion', () => {
  it.each(['Why?', 'q'.repeat(140), '😀'.repeat(140)])('keeps a question of up to 140 characters', (question) => {
    expect(shortQuestion(question)).toBe(question);
  });

  it('cuts after a whole word', () => {
    expect(shortQuestion(words(100))).toBe(`${words(28)}…`);
  });

  it.each(['localhost.', 'localhost,', 'localhost (', 'localhost. —'])('drops the punctuation of "%s"', (end) => {
    const start = `${'a'.repeat(120)} ${end}`;
    expect(shortQuestion(`${start} ${'b'.repeat(400)}`)).toBe(`${'a'.repeat(120)} localhost…`);
  });

  it.each([
    ['訳してください: ', '語'],
    ['Solve: ', '+x'],
    ['', '.'],
  ])('keeps the start of a long run after "%s"', (start, run) => {
    expect(shortQuestion(start + run.repeat(300))).toBe(`${(start + run.repeat(300)).slice(0, 140)}…`);
  });

  it.each(['q', '😀'])('cuts one long word of "%s" without breaking a character', (character) => {
    expect(shortQuestion(character.repeat(500))).toBe(`${character.repeat(140)}…`);
  });
});

it.each([
  ['2026-12-21', 'On\u00a0Dec\u00a021,'],
  ['2025-12-21', 'On\u00a0Dec\u00a021, 2025,'],
])('breaks the date %s of a Joker only before its year', (caughtOn, date) => {
  const joker = { question: 'Why?', timesMissed: 4, caughtOn, daysBetweenReviews: 11 };
  expect(jokerStoryText(joker, { today: '2026-12-24' })).toContain(date);
});
