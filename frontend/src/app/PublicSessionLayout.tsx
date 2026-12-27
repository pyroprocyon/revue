import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Suspense, useEffect, useRef } from 'react';
import { matchPath, Navigate, Outlet, useLocation, useNavigationType, useSearchParams } from 'react-router';
import { safeAccountReturnPath } from '../shared/navigation/accountReturnPath';
import { useAccountGateway } from '../features/account/presentation/AccountProvider';
import {
  forgetConfirmedProfile,
  invalidateConfirmation,
  lastConfirmedProfile,
  recentConfirmationTime,
} from '../features/account/presentation/confirmedProfile';
import { DeckUndoFeedback } from '../features/catalog/presentation/DeckUndoFeedback';
import { hasDeckUndoRecovery } from '../features/catalog/presentation/deckUndoHint';
import { noteVisitorSession } from '../shared/funnel/stepCounts';
import { forgetCsrfToken } from '../shared/http/sameOriginRequest';
import { HELP_PATH, SIGN_IN_PATH, TODAY_PATH, TRIAL_ROUTE } from '../shared/navigation/paths';
import { PublicSessionContext, publicSessionKey, usePublicSession } from '../shared/navigation/publicSession';
import { routeState } from '../shared/navigation/routeState';
import { onSessionChange, sessionRevision, sessionSnapshot } from '../shared/navigation/sessionChanges';
import { saveSignedInHint, shouldWaitForSession } from '../shared/navigation/signedInHint';
import { SessionCheckScreen } from '../shared/ui/MessageScreen';
import { LoadingStatus } from '../shared/ui/LoadingFeedback';
import { RouteErrorBoundary, RouteErrorPage } from '../shared/ui/RouteError';
import { WhenSlow } from '../shared/ui/WhenSlow';
import { ToastHost } from '../shared/ui/ToastHost';
import { useToastFeedback } from '../shared/ui/useToastFeedback';

/** Gives public pages session-aware navigation while private pages confirm access at their own boundary. */
export function PublicSessionLayout() {
  const gateway = useAccountGateway();
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigationType = useNavigationType();
  const revision = sessionRevision();
  const observedRevision = useRef(revision);
  const redirect = routeState(location);
  const sessionExpired = location.pathname === SIGN_IN_PATH && redirect.sessionExpired === true;
  const reuseSignedOutCheck =
    location.pathname === SIGN_IN_PATH &&
    navigationType === 'REPLACE' &&
    revision !== undefined &&
    redirect.signedOutRevision === revision;
  const reuseSignedInCheck =
    !sessionExpired &&
    !reuseSignedOutCheck &&
    queryClient.getQueryData(publicSessionKey) !== false &&
    recentConfirmationTime(queryClient, revision) !== undefined;
  const session = useQuery({
    queryKey: publicSessionKey,
    queryFn: ({ signal }) => gateway.signedIn(signal),
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    initialData: reuseSignedOutCheck ? false : reuseSignedInCheck || undefined,
    refetchOnMount: !reuseSignedOutCheck && !reuseSignedInCheck,
  });
  useEffect(() => {
    const filter = { queryKey: publicSessionKey, exact: true };
    function refreshSession() {
      forgetCsrfToken();
      invalidateConfirmation(queryClient);
      void queryClient.cancelQueries(filter).then(() => queryClient.invalidateQueries(filter));
    }
    function checkRevision() {
      const currentRevision = sessionRevision();
      if (currentRevision === observedRevision.current) return;
      observedRevision.current = currentRevision;
      refreshSession();
    }
    const stop = onSessionChange(checkRevision, refreshSession);
    checkRevision();
    return stop;
  }, [queryClient]);
  // A network failure during revalidation retains the last confirmed navigation. A signed-out response clears it.
  const confirmedStatus = session.data ? 'signed-in' : 'signed-out';
  const status = session.isPending ? 'checking' : confirmedStatus;
  const signedOutConfirmed = session.data === false;
  useEffect(() => {
    if (sessionExpired || signedOutConfirmed) forgetConfirmedProfile(queryClient);
  }, [sessionExpired, signedOutConfirmed, queryClient]);
  // A failed check has no answer, so it keeps the hint from the last confirmed one.
  const confirmedSignedIn = session.data;
  useEffect(() => {
    if (confirmedSignedIn !== undefined) saveSignedInHint(confirmedSignedIn);
  }, [confirmedSignedIn]);
  useEffect(() => {
    noteVisitorSession(confirmedSignedIn);
    return () => noteVisitorSession(undefined);
  }, [confirmedSignedIn]);
  const showHelpUndo =
    confirmedSignedIn === true &&
    session.isSuccess &&
    !session.isFetching &&
    Boolean(matchPath(HELP_PATH, location.pathname));
  return (
    <PublicSessionContext value={status}>
      <ToastHost />
      {showHelpUndo && (
        <HelpDeckUndo recentUsername={reuseSignedInCheck ? lastConfirmedProfile(queryClient)?.username : undefined} />
      )}
      <RouteErrorBoundary resetKey={location.pathname} fallback={<RouteErrorPage signedIn={status === 'signed-in'} />}>
        <Suspense
          // After Back during a download, production's Preact draws the earlier page outside the document unless the
          // boundary is new.
          key={location.pathname}
          fallback={
            <WhenSlow>
              <LoadingStatus
                className={matchPath(TRIAL_ROUTE, location.pathname) ? '[--loading-color:var(--color-saved-set)]' : ''}
              >
                Loading…
              </LoadingStatus>
            </WhenSlow>
          }
        >
          <Outlet />
        </Suspense>
      </RouteErrorBoundary>
    </PublicSessionContext>
  );
}

function HelpDeckUndo({ recentUsername }: Readonly<{ recentUsername?: string }>) {
  const gateway = useAccountGateway();
  const needsProfile = !recentUsername && hasDeckUndoRecovery();
  const profile = useQuery({
    queryKey: ['account', 'help-undo-profile', sessionSnapshot()],
    queryFn: ({ signal }) => gateway.current(signal),
    enabled: needsProfile,
    retry: false,
    networkMode: 'always',
    gcTime: 0,
  });
  const showRetry = needsProfile && profile.isError && !profile.isFetching;
  useToastFeedback('warning', showRetry ? 'Couldn’t check your account for Undo.' : null, {
    action: {
      label: 'Check again',
      run: () => {
        void profile.refetch();
      },
    },
  });
  const username =
    recentUsername ?? (needsProfile && profile.isSuccess && !profile.isFetching ? profile.data?.username : undefined);
  return username ? <DeckUndoFeedback key={username} username={username} /> : null;
}

export function GuestRoute() {
  const session = usePublicSession();
  const [search] = useSearchParams();
  if (session === 'checking' && shouldWaitForSession()) return <SessionCheckScreen />;
  if (session === 'signed-in') {
    return <Navigate to={safeAccountReturnPath(search.get('returnTo')) ?? TODAY_PATH} replace />;
  }
  return <Outlet />;
}
