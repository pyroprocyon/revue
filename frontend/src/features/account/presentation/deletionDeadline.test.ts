import { describe, expect, it } from 'vitest';
import { deletionDeadlineText } from './deletionDeadline';

const deadline = new Date(2026, 11, 28, 16, 12);

describe('the deletion deadline', () => {
  it('names the day and time and keeps each on one line', () => {
    const text = deletionDeadlineText(deadline.toISOString(), new Date(2026, 11, 21, 16, 12));
    expect(text).toBe('Mon, Dec\u00a028, 4:12\u00a0PM');
  });

  it('says today on the last day, but not on the same date of another month', () => {
    expect(deletionDeadlineText(deadline.toISOString(), new Date(2026, 11, 28, 0, 1))).toMatch(/^today, 4:12\sPM$/);
    expect(deletionDeadlineText(deadline.toISOString(), new Date(2026, 10, 28, 0, 1))).toMatch(/^Mon, /);
  });
});
