import { expect, test } from 'vitest';
import { testDistanceText } from './sharedDeck';

test('a test says how far away it is', () => {
  expect(testDistanceText({ type: 'EXAM', daysLeft: 12 })).toBe('Exam in 12 days');
  expect(testDistanceText({ type: 'QUIZ', daysLeft: 1 })).toBe('Quiz tomorrow');
  expect(testDistanceText({ type: 'EXAM', daysLeft: 0 })).toBe('Exam today');
});
