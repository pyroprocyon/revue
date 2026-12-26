import { REVIEW_BATCH_SIZE } from '../../../shared/product/studyRules';
import { cardNoun } from '../../../shared/ui/cardCount';
import { reviewTopicPath } from '../../../shared/navigation/paths';
import type { NewTopic, ReviewTopic } from '../application/reviews';
import { dateFormat } from './dateFormat';

export type TodayTopic = ReviewTopic | NewTopic;

const startFullBatch = `Start with ${REVIEW_BATCH_SIZE}`;

export const statusPanel = 'rounded-card pearl-card p-compact-gutter py-6 sm:p-8';

export function countDueCards(topics: readonly ReviewTopic[]) {
  return topics.reduce((count, topic) => count + topic.dueCards, 0);
}

export function countNewCards(topics: readonly NewTopic[]) {
  return topics.reduce((count, topic) => count + topic.newCards, 0);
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

/** "Monday, Dec 21" */
export const nextReviewText = dateFormat({ weekday: 'long', month: 'short', day: 'numeric' });
