import type { PublicSet, ReviewerGroup } from './publicContent';

const RELATED_REVIEWER_LIMIT = 3;

export type RelatedReviewers = { title: string; reviewers: PublicSet[] };

export function relatedReviewers(
  groups: ReviewerGroup[],
  current: Pick<PublicSet, 'setKey' | 'subject'>,
): RelatedReviewers {
  const others = groups.flatMap((group) => group.reviewers).filter((reviewer) => reviewer.setKey !== current.setKey);
  const sameSubject = others.filter((reviewer) => reviewer.subject === current.subject);
  if (current.subject && sameSubject.length > 0)
    return { title: `More in ${current.subject}`, reviewers: sameSubject.slice(0, RELATED_REVIEWER_LIMIT) };
  return { title: 'More reviewers', reviewers: others.slice(0, RELATED_REVIEWER_LIMIT) };
}
