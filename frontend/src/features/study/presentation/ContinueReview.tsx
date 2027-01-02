import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { useEffect, type ReactNode } from 'react';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import type { ExamNewCards } from '../application/exams';
import { ReviewFailure, type StudyQueue } from '../application/reviews';
import { TodayReviewCard } from './TodayReviewCard';
import type { useTodayQueue } from './ReviewProvider';
import { forgetReview } from './pausedReview';
import { reviewTopicPath, TODAY_PATH } from '../../../shared/navigation/paths';
import { secondaryButton } from '../../../shared/ui/buttonStyles';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { REVIEW_BATCH_SIZE } from '../../../shared/product/studyRules';

export function cardsLeftInReview({ continuation }: StudyQueue) {
  return continuation ? continuation.dueCards + continuation.newCards : 0;
}

export function ContinueReview({
  username,
  topic,
  query,
  overview,
  checking,
  fallback,
  otherReviews,
  wontFit,
  upNext,
  refreshProblem,
  onFinished,
}: Readonly<{
  username: string;
  topic: string;
  fallback: ReactNode;
  otherReviews: ReactNode;
  wontFit: ExamNewCards | undefined;
  upNext: ReactNode;
  refreshProblem: ReactNode;
  query: ReturnType<typeof useTodayQueue>;
  overview: StudyQueue;
  /** No read has said yet whether the paused review has cards left. */
  checking: boolean;
  onFinished: () => void;
}>) {
  const summary = overview.continuation;
  const remaining = cardsLeftInReview(overview);
  const unfinished = summary ? summary.dueCards + (summary.unintroducedCards ?? summary.newCards) : 0;

  const answered = query.isSuccess && !query.isFetching;

  useEffect(() => {
    if (answered && unfinished === 0) {
      forgetReview(username, topic);
      onFinished();
    }
  }, [answered, unfinished, username, topic, onFinished]);

  if (query.error instanceof ReviewFailure && query.error.kind === 'signed-out') {
    return <SessionExpiredRedirect returnTo={TODAY_PATH} />;
  }
  if (checking && query.isError) {
    return (
      <>
        <LoadProblemCard
          title="Your unfinished review couldn’t load"
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
          retryButtonClassName={otherReviews ? secondaryButton : undefined}
        />
        {otherReviews}
      </>
    );
  }
  if (checking && (query.isPending || query.isFetching)) {
    return (
      <>
        <WhenSlow>
          <LoadingStatus>Checking your remaining cards…</LoadingStatus>
        </WhenSlow>
        {otherReviews}
      </>
    );
  }
  const nextBatchCount = Math.min(remaining, REVIEW_BATCH_SIZE);

  return (
    <>
      {remaining === 0 ? (
        fallback
      ) : (
        <TodayReviewCard
          kind="continue"
          title={summary?.topicTitle}
          detail={`Next batch · ${cardCountLabel(nextBatchCount)}`}
          to={reviewTopicPath(topic, true)}
          action="Continue"
          wontFit={wontFit}
        >
          {upNext}
        </TodayReviewCard>
      )}
      {refreshProblem}
    </>
  );
}
