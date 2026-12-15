import { useEffect, type ReactNode } from 'react';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { ReviewFailure } from '../application/reviews';
import { TodayReviewCard } from './TodayReviewCard';
import type { useTodayQueue } from './ReviewProvider';
import { forgetReview } from './pausedReview';
import { reviewTopicPath, TODAY_PATH } from '../../../shared/navigation/paths';
import { ReadActionButton, ReadProblemMessage } from '../../../shared/ui/InlineRetryPanel';
import { indigoGlassButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { REVIEW_BATCH_SIZE } from '../../../shared/product/studyRules';

export function ContinueReview({
  username,
  topic,
  query,
  fallback,
  otherReviews,
  upNext,
  onFinished,
}: Readonly<{
  username: string;
  topic: string;
  fallback: ReactNode;
  otherReviews: ReactNode;
  upNext: ReactNode;
  query: ReturnType<typeof useTodayQueue>;
  onFinished: () => void;
}>) {
  const summary = query.data?.continuation;
  const remaining = summary ? summary.dueCards + summary.newCards : 0;
  const unfinished = summary ? summary.dueCards + (summary.unintroducedCards ?? summary.newCards) : 0;

  useEffect(() => {
    if (query.isSuccess && !query.isFetching && unfinished === 0) {
      forgetReview(username, topic);
      onFinished();
    }
  }, [query.isSuccess, query.isFetching, unfinished, username, topic, onFinished]);

  if (query.error instanceof ReviewFailure && query.error.kind === 'signed-out') {
    return <SessionExpiredRedirect returnTo={TODAY_PATH} />;
  }
  if (query.isError && remaining === 0) {
    return (
      <>
        <div className="rounded-card pearl-card p-compact-gutter sm:p-6">
          <ReadProblemMessage>Your unfinished review couldn’t load. Try again.</ReadProblemMessage>
          <ReadActionButton
            className={`${otherReviews ? secondaryButton : indigoGlassButton} mt-4`}
            onClick={() => void query.refetch()}
            disabled={query.isFetching}
          />
        </div>
        {otherReviews}
      </>
    );
  }
  if (query.isPending || (query.isFetching && remaining === 0)) {
    return (
      <>
        <WhenSlow>
          <LoadingStatus>Checking your remaining cards…</LoadingStatus>
        </WhenSlow>
        {otherReviews}
      </>
    );
  }
  if (remaining === 0) return fallback;
  const nextBatchCount = Math.min(remaining, REVIEW_BATCH_SIZE);

  return (
    <TodayReviewCard
      kind="continue"
      title={summary?.topicTitle}
      detail={`Next batch · ${cardCountLabel(nextBatchCount)}`}
      to={reviewTopicPath(topic, true)}
      action="Continue"
    >
      {upNext}
    </TodayReviewCard>
  );
}
