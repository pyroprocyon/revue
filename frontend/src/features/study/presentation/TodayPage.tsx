import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { useState } from 'react';
import { useLocation, useNavigationType, useOutletContext } from 'react-router';
import { useStartExamsRead } from './ExamProvider';
import { useTodayOverview } from './ReviewProvider';
import { examCardWasShown } from './examCardMemory';
import { pausedReview } from './pausedReview';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { TODAY_PATH } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';

const { usePageModule: useTodayOverviewModule, preload: loadTodayOverview } = pageModule(() =>
  import('./TodayOverview').then(({ TodayOverview }) => TodayOverview),
);

export { loadTodayOverview };

export function TodayPage() {
  const { username } = useOutletContext<{ username: string }>();
  const location = useLocation();
  const navigationType = useNavigationType();
  const [pausedTopic] = useState(() => pausedReview(username));
  const [expectsExamCard] = useState(() => examCardWasShown(username));
  const [justRead] = useState(() => navigationType === 'PUSH' && routeState(location).todayJustRead === true);
  const { query, overview, loading, signedOut } = useTodayOverview(pausedTopic, justRead);
  const examsRead = useStartExamsRead(username);
  const view = useTodayOverviewModule();
  // The queue leaves out paused cards, so only the exams' deck list tells a first visit from one with every deck paused.
  const awaitsDeckList = overview?.totalCards === 0 && !examsRead;
  const waiting = overview ? view === undefined || awaitsDeckList : loading;
  const showLoading = useFirstLoadNotice(waiting);
  if (signedOut) return <SessionExpiredRedirect returnTo={TODAY_PATH} />;
  if (overview && view && !awaitsDeckList) {
    if ('error' in view) throw view.error;
    const TodayOverview = view.component;
    return (
      <WorkspacePage title="Your review" pinnedHeader>
        <TodayOverview
          query={query}
          overview={overview}
          username={username}
          pausedTopic={pausedTopic}
          expectsExamCard={expectsExamCard}
        />
      </WorkspacePage>
    );
  }
  return (
    <WorkspacePage title="Your review" pinnedHeader>
      {waiting ? (
        showLoading && (
          <LoadingPlaceholder kind="today" className={expectsExamCard ? '' : 'today-room-below'}>
            Loading your review…
          </LoadingPlaceholder>
        )
      ) : (
        <LoadProblemCard
          title="Your review couldn’t load"
          onRetry={() => void query.refetch()}
          retrying={query.isFetching}
        />
      )}
    </WorkspacePage>
  );
}
