import { describe, expect, it } from 'vitest';
import { historySet } from '../../../test/fixtures';
import { relatedReviewers } from './relatedReviewers';

function reviewer(setKey: string, subject: string | undefined) {
  return { ...historySet, setKey, title: setKey, subject };
}

const current = reviewer('current', 'Biology');
const keysOf = (related: ReturnType<typeof relatedReviewers>) => related.reviewers.map(({ setKey }) => setKey);

describe('relatedReviewers', () => {
  it('offers at most three others on the same subject, from any group, and never the current one', () => {
    const related = relatedReviewers(
      [
        { title: 'Start here', reviewers: [reviewer('starter', 'Biology'), reviewer('math', 'Math')] },
        { title: 'Biology', reviewers: [current, ...['a', 'b', 'c'].map((key) => reviewer(key, 'Biology'))] },
      ],
      current,
    );

    expect(related.title).toBe('More in Biology');
    expect(keysOf(related)).toEqual(['starter', 'a', 'b']);
  });

  it('offers other subjects when no other reviewer shares this one', () => {
    const related = relatedReviewers([{ title: 'All', reviewers: [current, reviewer('math', 'Math')] }], current);

    expect(related.title).toBe('More reviewers');
    expect(keysOf(related)).toEqual(['math']);
  });

  it('does not treat reviewers without a subject as one subject', () => {
    const unnamed = reviewer('unnamed', undefined);
    const related = relatedReviewers([{ title: 'All', reviewers: [unnamed, reviewer('other', undefined)] }], unnamed);

    expect(related.title).toBe('More reviewers');
    expect(keysOf(related)).toEqual(['other']);
  });
});
