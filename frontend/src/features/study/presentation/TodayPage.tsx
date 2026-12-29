import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { useContext, useState } from 'react';
import { useLocation, useNavigationType, useOutletContext } from 'react-router';
import { useStartExamsRead } from './ExamProvider';
import { useTodayOverview } from './ReviewProvider';
import { examCardWasShown } from './examCardMemory';
import { lastToday } from './lastToday';
import { pausedReview } from './pausedReview';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { TODAY_PATH } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { UnconfirmedAccountContext } from '../../../shared/navigation/UnconfirmedAccountContext';
import { LoadingPlaceholder, LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';

const { usePageModule: useTodayOverviewModule, preload: loadTodayOverview } = pageModule(() =>
  import('./TodayOverview').then(({ TodayOverview }) => TodayOverview),
);

export { loadTodayOverview };

/** Opens before the server confirms the account, with the Today this browser last showed. */
export function TodayPage() {
  const { username } = useOutletContext<{ username: string }>();
  const [pausedTopic] = useState(() => pausedReview(username));
  const [expectsExamCard] = useState(() => examCardWasShown(username));
  const { query, answer, last, waitsForAnswer, signedOut, accountNotice, problem } = useTodayAnswer(
    username,
    pausedTopic,
  );
  const view = useTodayOverviewModule();
  const shown = answer ?? last?.queue;
  const waiting = shown ? view === undefined : waitsForAnswer;
  const showLoading = useFirstLoadNotice(waiting);
  if (signedOut) return <SessionExpiredRedirect returnTo={TODAY_PATH} />;
  if (accountNotice) return accountNotice;
  if (shown && view) {
    if ('error' in view) throw view.error;
    const TodayOverview = view.component;
    const updating = !answer && !problem && last?.hasCounts;
    return (
      <WorkspacePage title="Your review" headingStatus={updating && <UpdatingStatus />} pinnedHeader>
        <TodayOverview
          query={query}
          overview={shown}
          last={last}
          showsLast={!answer}
          problem={problem}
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

function UpdatingStatus() {
  return (
    <WhenSlow>
      <LoadingStatus className="today-updating">Updating…</LoadingStatus>
    </WhenSlow>
  );
}

function useTodayAnswer(username: string, pausedTopic: string | null) {
  const location = useLocation();
  const navigationType = useNavigationType();
  const account = useContext(UnconfirmedAccountContext);
  const confirmed = account === null;
  const [last] = useState(() => (confirmed ? null : lastToday(username)));
  const [justRead] = useState(() => navigationType === 'PUSH' && routeState(location).todayJustRead === true);
  const { query, overview, loading, signedOut } = useTodayOverview(pausedTopic, justRead, confirmed);
  const examsRead = useStartExamsRead(username, confirmed);
  // The queue leaves out paused cards, so only the exams' deck list tells a first visit from one with every deck paused.
  const awaitsDeckList = overview?.totalCards === 0 && !examsRead;
  const accountProblem = account?.failed ? { onRetry: account.checkAgain } : null;
  const readProblem = confirmed && !overview && !loading ? { onRetry: () => void query.refetch() } : null;
  const problem = accountProblem ?? readProblem;
  return {
    query,
    last,
    signedOut,
    answer: awaitsDeckList ? undefined : overview,
    waitsForAnswer: !confirmed || awaitsDeckList || loading,
    accountNotice: last ? null : account?.failed?.notice,
    problem: last && problem && { ...problem, readAt: last.readAt },
  };
}
