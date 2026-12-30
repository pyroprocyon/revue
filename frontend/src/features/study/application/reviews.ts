import type { Aces } from './aces';
import type { TodayProgress } from './reachedToday';

export type StudyCard = {
  id: string;
  question: string;
  answer: string;
  explanation: string | null;
  memoryHook: string | null;
  source: string | null;
  setTitle: string;
  publisherName: string | null;
  contentVersion: number;
  version: number;
};
export type ReviewTopic = { id: string; title: string; dueCards: number; examName?: string | null };
/** An exam's deck or saved reviewer with nothing due and new cards that fit what is left of today's allowance. */
export type NewTopic = { id: string; title: string; newCards: number; examName: string };
export type StudyDay = { date: string; studied: boolean };
export type ReviewSelection = { topic: string; includeNew: boolean };

export type StudyQueue = {
  totalCards: number;
  availableCards: number;
  dueCards: number;
  newCards: number;
  nextReviewDate: string | null;
  cards: StudyCard[];
  topics?: ReviewTopic[];
  newTopics?: NewTopic[];
  continuation?: Pick<StudyQueue, 'topicTitle' | 'dueCards' | 'newCards' | 'unintroducedCards'> | null;
  studyDays?: readonly StudyDay[];
  recoveryRefreshAfterMs?: number | null;
  topicTitle?: string | null;
  unintroducedCards?: number;
  daysStudied?: number | null;
  studyDay?: number | null;
  /** An older server doesn't send it. */
  progress?: TodayProgress | null;
};
/** Whole milliseconds, or null when the learner left the page. The typed text itself is never sent. */
export type Reveal = { revealMs: number | null; answerTyped: boolean };
export type AnswerTimes = Reveal & { ratingMs: number | null };
export type RatingRequest = AnswerTimes & {
  rating: 'AGAIN' | 'HARD' | 'GOOD' | 'EASY';
  attemptMode: 'ANSWERED' | 'SHOWN';
  requestId: string;
  expectedVersion: number;
  contentVersion: number;
};
export type ReviewResult = {
  cardId: string;
  requestId: string;
  reviewedAt: string;
  recommendedReviewDate: string;
  nextReviewDate: string;
  scheduleVersion: number;
};
export interface ReviewGateway {
  aces: (username: string, signal?: AbortSignal) => Promise<Aces>;
  prepareRating: (this: void) => void;
  queue: (
    username: string,
    selection?: ReviewSelection,
    summaryOnly?: boolean,
    pausedTopic?: string,
  ) => Promise<StudyQueue>;
  rate: (cardId: string, input: RatingRequest) => Promise<ReviewResult>;
}
export class ReviewFailure extends Error {
  constructor(
    readonly kind: 'signed-out' | 'expired-form' | 'unavailable' | 'conflict' | 'invalid' | 'unknown',
    readonly reason = '',
    readonly currentCard?: StudyCard,
  ) {
    super(kind);
  }
}
