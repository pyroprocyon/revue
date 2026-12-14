import { useState } from 'react';
import { useLocation, useNavigationType, useOutletContext } from 'react-router';
import { useTodayOverview } from './ReviewProvider';
import { pausedReview } from './pausedReview';
import { statusPanel } from './reviewPresentation';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { TODAY_PATH } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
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
  const [justRead] = useState(() => navigationType === 'PUSH' && routeState(location).todayJustRead === true);
  const { query, overview, loading, signedOut } = useTodayOverview(pausedTopic, justRead);
  const view = useTodayOverviewModule();
  const waiting = overview ? view === undefined : loading;
  const showLoading = useFirstLoadNotice(waiting);
  if (signedOut) return <SessionExpiredRedirect returnTo={TODAY_PATH} />;
  if (overview && view) {
    if ('error' in view) throw view.error;
    const TodayOverview = view.component;
    return (
      <WorkspacePage title="Your review">
        <TodayOverview query={query} overview={overview} username={username} pausedTopic={pausedTopic} />
      </WorkspacePage>
    );
  }
  return (
    <WorkspacePage title="Your review">
      {waiting ? (
        showLoading && <LoadingPlaceholder kind="today">Loading your review…</LoadingPlaceholder>
      ) : (
        <div className={statusPanel}>
          <p role="alert">
            <InlineWarning>Your review couldn’t load. Try again.</InlineWarning>
          </p>
          <button
            type="button"
            disabled={query.isFetching}
            className={`${indigoGlassButton} mt-4`}
            onClick={() => void query.refetch()}
          >
            Try again
          </button>
        </div>
      )}
    </WorkspacePage>
  );
}
