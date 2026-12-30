import { expect, it } from 'vitest';
import { finishTitle } from './dayCardFinish';

const today = '2026-12-25';

it.each([
  ['no day card', null, 'Nice work!'],
  ['a new day card', { day: 1078, isNew: true, next: null }, 'Day 1,078 is yours!'],
  [
    'a new day card with nothing left',
    { day: 23, isNew: true, next: { date: '2026-12-26', today } },
    'Day 23 is yours!',
  ],
  ['cards left later that day', { day: 23, isNew: false, next: null }, 'Nice work!'],
  ['cards again tomorrow', { day: 23, isNew: false, next: { date: '2026-12-26', today } }, 'See you tomorrow!'],
  ['cards again in six days', { day: 23, isNew: false, next: { date: '2026-12-31', today } }, 'See you Thursday!'],
  ['cards again in a week', { day: 23, isNew: false, next: { date: '2027-01-01', today } }, 'See you Jan 1!'],
])('titles the finish with %s', (_, dayCard, title) => {
  expect(finishTitle(dayCard && { ...dayCard, milestones: [] })).toBe(title);
});
