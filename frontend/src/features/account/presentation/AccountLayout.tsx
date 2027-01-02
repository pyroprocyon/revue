import { MessageCard } from '../../../shared/ui/MessageCard';
import { CircleAlert } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode, type Ref } from 'react';
import { matchPath, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { safeAccountReturnPath } from '../../../shared/navigation/accountReturnPath';
import type { AccountProfile } from '../application/account';
import { useAccountGateway } from './AccountProvider';
import { onSessionChange, sessionRevision } from '../../../shared/navigation/sessionChanges';
import {
  lastLearner,
  rememberLastLearner,
  remembersSignIn,
  saveSignedInHint,
} from '../../../shared/navigation/signedInHint';
import {
  UnconfirmedAccountContext,
  type UnconfirmedAccount,
} from '../../../shared/navigation/UnconfirmedAccountContext';
import {
  invalidateConfirmation,
  lastConfirmedProfile,
  recentConfirmationTime,
  rememberConfirmedProfile,
  withinSessionWindow,
} from './confirmedProfile';
import { noteUnconfirmedPasswordChange } from './unconfirmedPasswordChange';
import {
  bindWritesTo,
  forgetCsrfToken,
  onConfirmedWrite,
  onOutdatedPage,
  onSessionMismatch,
} from '../../../shared/http/sameOriginRequest';
import { loadPage } from '../../../shared/navigation/pageLoads';
import { SETS_PATH, TODAY_PATH, signInPath } from '../../../shared/navigation/paths';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { SignInLoadingScreen } from '../../../shared/ui/MessageScreen';
import { NavigationLink } from '../../../shared/ui/NavigationLink';
import { PageLayout } from '../../../shared/ui/PageLayout';
import { RouteErrorBoundary, RouteErrorCard } from '../../../shared/ui/RouteError';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { StudyLayout } from '../../../shared/ui/StudyLayout';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { WorkspaceLayout } from '../../../shared/ui/WorkspaceLayout';
import { focusRequested, FocusRequestContext, InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { ToastHost } from '../../../shared/ui/ToastHost';
import { pendingLoginKey } from '../../../shared/cache/queryKeys';

type Session =
  | { status: 'loading' }
  | { status: 'signed-out'; revision: ReturnType<typeof sessionRevision> }
  | { status: 'ready'; profile: AccountProfile };
type Layout = 'workspace' | 'study' | 'form';

const OUTDATED_STEP_MESSAGE = 'Your last change wasn’t sent. Go to Today to keep studying.';
const OUTDATED_PAGE_MESSAGE =
  'Your last change wasn’t sent. Copy anything you typed, then go to Today. If your decks are missing there, they’re still saved, and you can edit them again once they’re back.';

/**
 * Private routes mount only for an account the server confirmed. A short tab switch can reuse that confirmation. Account changes in other
 * tabs and rejected sessions always require a fresh server response before private controls become active again.
 *
 * `opensUnconfirmed` names the one route that mounts sooner, and only in a browser that remembers a sign-in. Its page
 * reads `UnconfirmedAccountContext`, and sends nothing until that turns null.
 */
export function AccountLayout({
  layout = 'workspace',
  loadingHeader,
  opensUnconfirmed,
  pendingReads: PendingReads,
  feedback: Feedback,
}: Readonly<{
  layout?: Layout;
  loadingHeader?: ReactNode;
  opensUnconfirmed?: string;
  pendingReads?: React.ComponentType<{ username: string }>;
  feedback?: React.ComponentType<{ username: string }>;
}>) {
  const location = useLocation();
  const navigate = useNavigate();
  const pendingTab = useRef<{ from: string; to: string; learner: string | null } | null>(null);
  const gateway = useAccountGateway();
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session>(() => {
    const profile = lastConfirmedProfile(queryClient);
    return profile ? { status: 'ready', profile } : { status: 'loading' };
  });
  // A remembered account starts unpaused so its page can take route-entry focus. The first check pauses it at once.
  const [checking, setChecking] = useState(
    () => session.status === 'loading' || document.visibilityState !== 'visible',
  );
  const [verificationError, setVerificationError] = useState(false);
  const [outdated, setOutdated] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const learner = session.status === 'ready' ? session.profile.username : null;
  const pendingLogin = queryClient.getQueryData<string>(pendingLoginKey);
  const lastUsername = useRef(learner ?? pendingLogin);
  const [startsAsLearner] = useState(remembersSignIn);
  const [expectedLearner] = useState(() => pendingLogin ?? lastLearner() ?? '');
  const [reviewHeader, setReviewHeader] = useState<HTMLDivElement | null>(null);
  const privateContent = useRef<HTMLDivElement>(null);
  const previousFocus = useRef<HTMLElement | null>(null);
  const pendingFocus = useRef<HTMLElement | null>(null);
  const tryAgain = useRef<HTMLButtonElement>(null);
  const scrollBeforeError = useRef<number | null>(null);
  const requestFocus = useCallback((target: HTMLElement | null, replaceDeferredFocusOf?: HTMLElement) => {
    if (replaceDeferredFocusOf && (pendingFocus.current ?? previousFocus.current) !== replaceDeferredFocusOf) return;
    if (privateContent.current?.inert) pendingFocus.current = target;
    else focusRequested(target);
  }, []);

  useEffect(() => {
    if (learner) queryClient.removeQueries({ queryKey: pendingLoginKey, exact: true });
  }, [learner, queryClient]);

  useEffect(() => {
    bindWritesTo(learner);
    return () => bindWritesTo(null);
  }, [learner]);

  useEffect(() => {
    const stopHearingOutdated = onOutdatedPage(() => setOutdated(true));
    const stopHearingConfirmed = onConfirmedWrite(() => setOutdated(false));
    return () => {
      stopHearingOutdated();
      stopHearingConfirmed();
    };
  }, []);

  // This effect comes before the session check on purpose. On mount it finds nothing to restore,
  // so it cannot drop the focus that the first check of a remembered account records right after.
  useEffect(() => {
    if (checking || verificationError) return;
    const requested = pendingFocus.current;
    const focusTarget = requested ?? previousFocus.current;
    pendingFocus.current = null;
    previousFocus.current = null;
    if (focusTarget && document.activeElement === document.body && privateContent.current?.contains(focusTarget)) {
      if (requested) focusRequested(requested);
      else focusTarget.focus({ preventScroll: true });
    }
  }, [checking, verificationError]);

  useLayoutEffect(() => {
    scrollBeforeError.current = null;
  }, [location.key]);

  // The notice loads above the page. A scrolled browser keeps the content still, which leaves the notice off screen.
  useLayoutEffect(() => {
    if (verificationError) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      tryAgain.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    } else if (scrollBeforeError.current !== null) {
      window.scrollTo({ top: scrollBeforeError.current, behavior: 'instant' });
      scrollBeforeError.current = null;
    }
  }, [verificationError]);

  useEffect(() => {
    if (checking) return;
    const tab = pendingTab.current;
    pendingTab.current = null;
    if (
      tab &&
      !verificationError &&
      tab.learner === learner &&
      tab.from === location.key &&
      tab.to !== location.pathname + location.search + location.hash
    ) {
      void navigate(tab.to);
    }
  }, [checking, verificationError, learner, location.key, location.pathname, location.search, location.hash, navigate]);

  useEffect(() => {
    let pendingRequest: { controller: AbortController; startedAt: number } | undefined;
    let leftSinceLastReturn = true;
    let revision = sessionRevision();
    let confirmedAt = recentConfirmationTime(queryClient, revision);
    async function checkSession() {
      confirmedAt = undefined;
      invalidateConfirmation(queryClient);
      pendingRequest?.controller.abort();
      const request = { controller: new AbortController(), startedAt: Date.now() };
      pendingRequest = request;
      const activeElement = document.activeElement;
      if (activeElement instanceof HTMLElement && privateContent.current?.contains(activeElement)) {
        previousFocus.current = activeElement;
      }
      setChecking(true);
      setVerificationError(false);
      try {
        const profile = await gateway.current(request.controller.signal);
        if (pendingRequest !== request) return;
        if (storedSessionChanged()) {
          recheckAfterSessionMismatch();
          return;
        }
        if (leftSinceLastReturn && !withinSessionWindow(request.startedAt)) {
          pendingRequest = undefined;
          checkVisibleSession();
          return;
        }
        if (profile !== null) confirmedAt = Date.now();
        if (lastUsername.current !== profile?.username || profile === null) {
          previousFocus.current = null;
          pendingFocus.current = null;
          queryClient.clear();
        }
        lastUsername.current = profile?.username;
        if (profile !== null) {
          rememberConfirmedProfile(queryClient, profile, revision);
          saveSignedInHint(true);
          rememberLastLearner(profile.username);
          noteUnconfirmedPasswordChange(false);
        } else {
          saveSignedInHint(false);
        }
        setSession(profile === null ? { status: 'signed-out', revision } : { status: 'ready', profile });
      } catch {
        if (pendingRequest === request) {
          discardPendingLoginReads();
          scrollBeforeError.current = window.scrollY;
          setVerificationError(true);
        }
      } finally {
        if (pendingRequest === request) {
          pendingRequest = undefined;
          setChecking(false);
        }
      }
    }
    function canReuseRecentCheck() {
      return revision !== undefined && withinSessionWindow(pendingRequest?.startedAt ?? confirmedAt);
    }
    function storedSessionChanged() {
      return sessionRevision() !== revision;
    }
    function markForReturn() {
      leftSinceLastReturn = true;
    }
    function checkVisibleSession() {
      if (document.visibilityState !== 'visible') {
        markForReturn();
        return;
      }
      const returning = leftSinceLastReturn;
      leftSinceLastReturn = false;
      if (storedSessionChanged()) {
        recheckAfterSessionMismatch();
      } else if (returning && !canReuseRecentCheck()) {
        void checkSession();
      }
    }
    function discardPendingLoginReads() {
      if (!queryClient.getQueryData(pendingLoginKey)) return;
      queryClient.clear();
      lastUsername.current = undefined;
    }
    function recheckAfterSessionMismatch() {
      discardPendingLoginReads();
      revision = sessionRevision();
      pendingTab.current = null;
      forgetCsrfToken();
      void checkSession();
    }
    function restorePage(event: PageTransitionEvent) {
      if (event.persisted) checkVisibleSession();
    }
    const stopHearingChanges = onSessionChange(() => {
      if (storedSessionChanged()) recheckAfterSessionMismatch();
    }, recheckAfterSessionMismatch);
    checkVisibleSession();
    // A visible secondary window can open before it gains focus for the first time.
    if (!document.hasFocus()) leftSinceLastReturn = true;
    window.addEventListener('pagehide', markForReturn);
    window.addEventListener('pageshow', restorePage);
    const stopHearingMismatches = onSessionMismatch(recheckAfterSessionMismatch);
    window.addEventListener('focus', checkVisibleSession);
    window.addEventListener('blur', markForReturn);
    document.addEventListener('visibilitychange', checkVisibleSession);
    return () => {
      pendingRequest?.controller.abort();
      pendingRequest = undefined;
      pendingTab.current = null;
      stopHearingMismatches();
      stopHearingChanges();
      window.removeEventListener('pagehide', markForReturn);
      window.removeEventListener('pageshow', restorePage);
      window.removeEventListener('focus', checkVisibleSession);
      window.removeEventListener('blur', markForReturn);
      document.removeEventListener('visibilitychange', checkVisibleSession);
    };
  }, [attempt, gateway, queryClient]);

  if (session.status === 'signed-out') {
    const returnTo =
      safeAccountReturnPath(location.pathname + location.search) ??
      safeAccountReturnPath(location.pathname) ??
      safeAccountReturnPath(new URLSearchParams(location.search).get('returnTo'));
    return (
      <>
        <SignInLoadingScreen />
        <Navigate to={signInPath(returnTo)} replace state={{ signedOutRevision: session.revision }} />
      </>
    );
  }

  // Out of date, every private write is refused. A review and the signup email question pause with it, while workspace
  // pages and their open forms stay usable, so the learner can copy text they haven’t sent.
  const outdatedStep = outdated && layout !== 'workspace';
  const interactionsPaused = checking || verificationError || outdatedStep;
  const noticeLevel = session.status === 'ready' ? 'h2' : 'h1';
  const isUnconfirmedPage =
    session.status === 'loading' &&
    startsAsLearner &&
    opensUnconfirmed !== undefined &&
    matchPath(opensUnconfirmed, location.pathname) !== null;
  const checkAgain = () => setAttempt((value) => value + 1);
  const verificationNotice = (
    <AccountNotice
      level={noticeLevel}
      title="Your account couldn’t load"
      message="Check your connection and try again."
      action="Try again"
      actionRef={tryAgain}
      onAction={checkAgain}
    />
  );
  const shownProfile = session.status === 'ready' ? session.profile : { username: expectedLearner };
  const shownLearner = shownProfile.username;
  const content = (
    <>
      {session.status === 'loading' && pendingLogin && !verificationError && PendingReads && (
        <PendingReads username={pendingLogin} />
      )}
      {checking && !isUnconfirmedPage && <SessionCheckStatus isFirstCheck={session.status === 'loading'} />}
      {verificationError && !isUnconfirmedPage && verificationNotice}
      {outdated && (
        <AccountNotice
          level={noticeLevel}
          title="Revue changed while this page was open"
          message={outdatedStep ? OUTDATED_STEP_MESSAGE : OUTDATED_PAGE_MESSAGE}
          action="Go to Today"
          onAction={() => loadPage(TODAY_PATH)}
        />
      )}
      {/* Preserve same-account drafts during verification; a different account starts fresh. */}
      {(session.status === 'ready' || isUnconfirmedPage) && (
        <div
          ref={privateContent}
          inert={interactionsPaused && !isUnconfirmedPage}
          className={outdatedStep ? 'opacity-50' : undefined}
        >
          <InteractionPausedContext value={interactionsPaused}>
            <ToastHost />
            {Feedback && session.status === 'ready' && <Feedback key={shownLearner} username={shownLearner} />}
            <FocusRequestContext value={requestFocus}>
              <RouteErrorBoundary resetKey={location.pathname + location.search} fallback={<RouteErrorCard signedIn />}>
                <UnconfirmedAccountContext
                  value={
                    isUnconfirmedPage ? unconfirmedAccount(verificationError, verificationNotice, checkAgain) : null
                  }
                >
                  <Outlet key={shownLearner} context={{ ...shownProfile, reviewHeader }} />
                </UnconfirmedAccountContext>
              </RouteErrorBoundary>
            </FocusRequestContext>
          </InteractionPausedContext>
        </div>
      )}
    </>
  );
  if (shownLayout(layout, session, startsAsLearner) === 'form') {
    return (
      <PageLayout top={<HomeLink to={TODAY_PATH} />}>
        <div className="public-page-form">{content}</div>
      </PageLayout>
    );
  }
  return layout === 'study' ? (
    <StudyLayout
      top={
        <>
          <div ref={setReviewHeader} className="active-review-header empty:hidden">
            {session.status === 'loading' && loadingHeader}
          </div>
          <HomeLink to={TODAY_PATH} />
        </>
      }
    >
      <div className="pt-2 sm:pt-6">{content}</div>
    </StudyLayout>
  ) : (
    <WorkspaceLayout
      navigationDisabled={verificationError}
      onTabWhileChecking={
        checking && session.status === 'ready'
          ? (to) => {
              pendingTab.current = { from: location.key, to, learner };
            }
          : undefined
      }
    >
      {content}
    </WorkspaceLayout>
  );
}

function shownLayout(layout: Layout, session: Session, startsAsLearner: boolean): Layout {
  const isLikelyVisitor = session.status === 'loading' && !startsAsLearner;
  return isLikelyVisitor ? 'form' : layout;
}

function unconfirmedAccount(failed: boolean, notice: ReactNode, checkAgain: () => void): UnconfirmedAccount {
  return { failed: failed ? { notice } : null, checkAgain };
}

function SessionCheckStatus({ isFirstCheck }: Readonly<{ isFirstCheck: boolean }>) {
  if (isFirstCheck) {
    return (
      <WhenSlow>
        <LoadingStatus className="mb-4">Loading your account…</LoadingStatus>
        <NavigationLink to={SETS_PATH}>Browse reviewers</NavigationLink>
      </WhenSlow>
    );
  }
  return (
    <WhenSlow>
      <LoadingStatus className="phone-insets pointer-events-none fixed top-[max(0.5rem,var(--phone-edge-gutter))] z-(--layer-chrome) mx-auto w-fit rounded-control bg-surface px-3 py-2 shadow-floating">
        Checking your session…
      </LoadingStatus>
    </WhenSlow>
  );
}

function AccountNotice({
  level,
  title,
  message,
  action,
  actionRef,
  onAction,
}: Readonly<{
  level: 'h1' | 'h2';
  title: string;
  message: string;
  action: string;
  actionRef?: Ref<HTMLButtonElement>;
  onAction: () => void;
}>) {
  return (
    <MessageCard
      as="section"
      icon={CircleAlert}
      tone="problem"
      title={title}
      heading={level}
      className="account-notice"
      actions={
        <button ref={actionRef} type="button" onClick={onAction} className={indigoGlassButton}>
          {action}
        </button>
      }
    >
      {message}
    </MessageCard>
  );
}
