import { REVIEW_BATCH_SIZE, REVIEW_TIME_ZONE, REVIEW_TIME_ZONE_OFFSET } from '../../../shared/product/studyRules';
import { cardNoun } from '../../../shared/ui/cardCount';
import { reviewTopicPath } from '../../../shared/navigation/paths';
import type { NewTopic, ReviewTopic } from '../application/reviews';

export type TodayTopic = ReviewTopic | NewTopic;

const startFullBatch = `Start with ${REVIEW_BATCH_SIZE}`;

export const statusPanel = 'rounded-card pearl-card p-compact-gutter py-6 sm:p-8';

export function countDueCards(topics: readonly ReviewTopic[]) {
  return topics.reduce((count, topic) => count + topic.dueCards, 0);
}

export function reviewAction(count: number) {
  return count >= REVIEW_BATCH_SIZE ? startFullBatch : `Review ${count} ${cardNoun(count)}`;
}

export function isNewTopic(topic: TodayTopic): topic is NewTopic {
  return 'newCards' in topic;
}

export function topicPath(topic: TodayTopic) {
  return reviewTopicPath(topic.id, isNewTopic(topic));
}

export function topicAction(topic: TodayTopic) {
  if (!isNewTopic(topic)) return reviewAction(topic.dueCards);
  return topic.newCards >= REVIEW_BATCH_SIZE ? startFullBatch : `Start ${newCardsText(topic)}`;
}

export function newCardsText({ newCards }: NewTopic) {
  return `${newCards} new ${cardNoun(newCards)}`;
}

export function nextReviewText(date: string) {
  const parsed = new Date(`${date}T00:00:00${REVIEW_TIME_ZONE_OFFSET}`);
  return new Intl.DateTimeFormat('en', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
    timeZone: REVIEW_TIME_ZONE,
  }).format(parsed);
}
