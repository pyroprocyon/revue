import { reviewTopic } from '../../../shared/navigation/paths';

type DueCounts = ReadonlyMap<string, number>;

export function decksMostDueFirst<T extends { id: string }>(decksInOrderMade: readonly T[], counts: DueCounts) {
  const dueOf = (deck: T) => counts.get(reviewTopic('deck', deck.id)) ?? 0;
  return decksInOrderMade.toSorted((left, right) => dueOf(right) - dueOf(left));
}

export function reviewersMostDueFirst<T extends { id: string; savedAt: string }>(
  reviewers: readonly T[],
  counts: DueCounts,
) {
  const dueOf = (reviewer: T) => counts.get(reviewTopic('set', reviewer.id)) ?? 0;
  return reviewers.toSorted(
    (left, right) => dueOf(right) - dueOf(left) || Date.parse(left.savedAt) - Date.parse(right.savedAt),
  );
}
