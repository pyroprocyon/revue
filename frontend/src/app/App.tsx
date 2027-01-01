import { UnsavedDeckChanges } from '../features/catalog/presentation/UnsavedDeckChanges';
import { PendingLoginReads } from './PendingLoginReads';
import { ReviewProvider } from '../features/study/presentation/ReviewProvider';
import { LibraryDueCounts } from '../features/study/presentation/LibraryDueCounts';
import { ReviewHeading, StudySessionHeading } from '../features/study/presentation/ReviewHeading';
import { loadTodayOverview, TodayPage } from '../features/study/presentation/TodayPage';
import { httpReviews } from '../features/study/infrastructure/httpReviews';
import { ExamProvider } from '../features/study/presentation/ExamProvider';
import { NearestExamDayFacts } from '../features/study/presentation/NearestExamDayFacts';
import { httpExams } from '../features/study/infrastructure/httpExams';
import { LibraryProvider } from '../features/catalog/presentation/LibraryProvider';
import { LibraryBrowsingLayout } from '../features/catalog/presentation/LibraryBrowsingLayout';
import {
  LibraryRoute,
  preloadLibraryPage,
  preloadSavedSetBrowser,
} from '../features/catalog/presentation/LibraryRoute';
import { httpLibrary } from '../features/catalog/infrastructure/httpLibrary';
import { DeckUndoFeedback } from '../features/catalog/presentation/DeckUndoFeedback';
import { SavedCopyExam } from './pages/SavedCopyExam';
import { DeckProvider, useDeckGateway } from '../features/catalog/presentation/DeckProvider';
import { DeckPage, preloadDeckContent } from '../features/catalog/presentation/DeckPage';
import { httpDecks } from '../features/catalog/infrastructure/httpDecks';
import { httpAccount } from '../features/account/infrastructure/httpAccount';
import { AccountProvider } from '../features/account/presentation/AccountProvider';
import { AccountLayout } from '../features/account/presentation/AccountLayout';
import { httpPublicContent } from '../features/catalog/infrastructure/httpPublicContent';
import { PublicContentProvider } from '../features/catalog/presentation/PublicContentProvider';
import { createElement, Suspense, useEffect, useLayoutEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { matchPath, Navigate, Route, Routes, useLocation, useMatch, useOutletContext } from 'react-router';
import { shouldWaitForSession } from '../shared/navigation/signedInHint';
import { deferredPage } from '../shared/navigation/deferredPage';
import { pageModule } from '../shared/navigation/usePageModule';
import { SessionCheckScreen, SignInLoadingScreen } from '../shared/ui/MessageScreen';
import { LoadingPlaceholder, LoadingStatus } from '../shared/ui/LoadingFeedback';
import { SharedPageFraming } from '../shared/ui/PublicPageSurface';
import { WhenSlow } from '../shared/ui/WhenSlow';
import { WorkspacePage } from '../shared/ui/WorkspacePage';
import {
  browserRoutes,
  TODAY_PATH,
  ACES_PATH,
  REVIEW_TOPIC_ROUTE,
  START_TOPIC_ROUTE,
  PRACTICE_ROUTE,
  HOME_PATH,
  TRIAL_ROUTE,
  LIBRARY_PATH,
  RECENTLY_DELETED_PATH,
  PUBLISHED_PATH,
  NEW_DECK_PATH,
  DECK_ROUTE,
  PASTE_CARDS_ROUTE,
  ACCOUNT_PATH,
  SIGNUP_EMAIL_PATH,
  isPositiveLongId,
  keepsScrollPosition,
  RECOVERY_EMAIL_HASH,
  SIGN_IN_PATH,
} from '../shared/navigation/paths';
import { mountBrowserPages } from './browserPages';
import { PageUnderTitle } from './PageUnderTitle';

const { Page: PublicRoutes, preload: loadPublicRoutes } = deferredPage(() =>
  import('./PublicRoutes').then(({ PublicRoutes }) => PublicRoutes),
);

const { Page: AcesPage, preload: loadAcesPage } = deferredPage(() =>
  import('../features/study/presentation/AcesPage').then(({ AcesPage }) => AcesPage),
);
const { Page: AccountPage, preload: loadAccountPage } = deferredPage(() =>
  import('../features/account/presentation/AccountPage').then(({ AccountPage }) => AccountPage),
);
const { Page: SignupEmailPage, preload: loadSignupEmailPage } = deferredPage(() =>
  import('../features/account/presentation/SignupEmailPage').then(({ SignupEmailPage }) => SignupEmailPage),
);
const { Page: PublishedPage, preload: loadPublishedPage } = deferredPage(() =>
  import('../features/catalog/presentation/PublishedPage').then(({ PublishedPage }) => PublishedPage),
);
const { Page: NewDeckPage, preload: loadNewDeckPage } = deferredPage(() =>
  import('../features/catalog/presentation/NewDeckPage').then(({ NewDeckPage }) => NewDeckPage),
);
const { usePageModule: useReviewPage, preload: loadReviewPage } = pageModule(() =>
  import('../features/study/presentation/ReviewPage').then(({ ReviewPage }) => ReviewPage),
);
const { usePageModule: usePracticePage, preload: loadPracticePage } = pageModule(() =>
  import('../features/study/presentation/PracticePage').then(({ PracticePage }) => PracticePage),
);
const { Page: PasteCardsPage, preload: loadPasteCardsPage } = deferredPage(() =>
  import('../features/catalog/presentation/PasteCardsPage').then(({ PasteCardsPage }) => PasteCardsPage),
);
const { Page: RecentlyDeletedPage, preload: loadRecentlyDeletedPage } = deferredPage(() =>
  import('../features/catalog/presentation/RecentlyDeletedPage').then(({ RecentlyDeletedPage }) => RecentlyDeletedPage),
);

const workspacePages = [
  [NEW_DECK_PATH, loadNewDeckPage],
  [PASTE_CARDS_ROUTE, loadPasteCardsPage],
  [RECENTLY_DELETED_PATH, loadRecentlyDeletedPage],
  [TODAY_PATH, loadTodayOverview],
  [ACES_PATH, loadAcesPage],
  [REVIEW_TOPIC_ROUTE, loadReviewPage],
  [START_TOPIC_ROUTE, loadReviewPage],
  [PRACTICE_ROUTE, loadPracticePage],
  [ACCOUNT_PATH, loadAccountPage],
  [SIGNUP_EMAIL_PATH, loadSignupEmailPage],
  [PUBLISHED_PATH, loadPublishedPage],
] as const;

const privateRoutes = [
  browserRoutes.accountPages,
  browserRoutes.libraryPages,
  browserRoutes.signupPages,
  browserRoutes.focusedPages,
  browserRoutes.redirects,
].flatMap((routes) => Object.values(routes));

function preload(load: () => Promise<unknown>) {
  void load().catch(() => {
    // The route error boundary handles a failed download if the page opens.
  });
}

export function preloadNextPage({ pathname, search }: Pick<Location, 'pathname' | 'search'>) {
  if (!shouldWaitForSession()) {
    if (privateRoutes.some((route) => matchPath(route, pathname))) {
      preload(loadPublicRoutes);
      preload(() => import('../features/account/presentation/AccountForm'));
    }
    return;
  }
  const page = workspacePages.find(([pattern]) => matchPath(pattern, pathname));
  if (page) preload(page[1]);
  if (matchPath(LIBRARY_PATH, pathname)) {
    const params = new URLSearchParams(search);
    if (params.get('shelf') === 'saved' && isPositiveLongId(params.get('set') ?? '')) {
      preload(preloadSavedSetBrowser);
    }
  }
}

/** Public journeys choose their layout; private routes share the confirmed account boundary. */
export function App() {
  return (
    <AccountProvider gateway={httpAccount}>
      <ReviewProvider gateway={httpReviews}>
        <LibraryProvider gateway={httpLibrary}>
          <DeckProvider gateway={httpDecks}>
            <PublicContentProvider reader={httpPublicContent}>
              <ScrollOnNavigation />
              <DropCanonicalLinkAfterNavigation />
              <SharedPageFraming>
                <Routes>
                  <Route
                    path="*"
                    element={
                      <Suspense fallback={<PublicRouterLoading />}>
                        <PublicRoutes />
                      </Suspense>
                    }
                  />
                  <Route
                    element={
                      <AccountLayout
                        opensUnconfirmed={TODAY_PATH}
                        pendingReads={PendingLoginReads}
                        feedback={DeckUndoFeedback}
                      />
                    }
                  >
                    {mountBrowserPages(browserRoutes.accountPages, {
                      today: (
                        <ExamProvider gateway={httpExams}>
                          <TodayPage />
                        </ExamProvider>
                      ),
                      published: (
                        <DeferredWorkspacePage title="Reviewers">
                          <PublishedPage />
                        </DeferredWorkspacePage>
                      ),
                      aces: (
                        <PageUnderTitle title="Wins">
                          <AcesPage />
                        </PageUnderTitle>
                      ),
                      account: (
                        <PageUnderTitle title="Account">
                          <AccountPage />
                        </PageUnderTitle>
                      ),
                    })}
                    <Route element={<LibraryBrowsingLayout />}>
                      <Route element={<UnsavedDeckChanges />}>
                        {mountBrowserPages(browserRoutes.libraryPages, {
                          library: (
                            <LibraryDueCounts>
                              <LibraryRoute />
                            </LibraryDueCounts>
                          ),
                          recentlyDeleted: (
                            <DeferredWorkspacePage title="Recently deleted">
                              <RecentlyDeletedPage />
                            </DeferredWorkspacePage>
                          ),
                          newDeck: (
                            <DeferredWorkspacePage title="Create a deck">
                              <NewDeckPage />
                            </DeferredWorkspacePage>
                          ),
                          deck: <DeckPage SavedCopyExam={SavedCopyExam} />,
                          pasteCards: (
                            <ExamProvider gateway={httpExams}>
                              <NearestExamDayFacts>
                                <DeferredWorkspacePage title="Paste cards">
                                  <PasteCardsPage />
                                </DeferredWorkspacePage>
                              </NearestExamDayFacts>
                            </ExamProvider>
                          ),
                        })}
                      </Route>
                    </Route>
                  </Route>
                  <Route element={<AccountLayout layout="form" pendingReads={PendingLoginReads} />}>
                    {mountBrowserPages(browserRoutes.signupPages, {
                      signupEmail: (
                        <Suspense
                          fallback={
                            <WhenSlow>
                              <LoadingStatus>Loading this page…</LoadingStatus>
                            </WhenSlow>
                          }
                        >
                          <SignupEmailPage />
                        </Suspense>
                      ),
                    })}
                  </Route>
                  {mountBrowserPages(browserRoutes.redirects, {
                    review: <Navigate to={TODAY_PATH} replace />,
                    you: <Navigate to={ACES_PATH} replace />,
                  })}
                  <Route
                    element={
                      <AccountLayout
                        layout="study"
                        loadingHeader={<StudyLoadingHeading />}
                        feedback={DeckUndoFeedback}
                      />
                    }
                  >
                    {mountBrowserPages(browserRoutes.focusedPages, {
                      reviewTopic: <DeferredReview />,
                      startTopic: <DeferredReview includeNew />,
                      practice: <DeferredPractice />,
                    })}
                  </Route>
                </Routes>
              </SharedPageFraming>
              <PreloadCollectionPage />
            </PublicContentProvider>
          </DeckProvider>
        </LibraryProvider>
      </ReviewProvider>
    </AccountProvider>
  );
}

function PublicRouterLoading() {
  const { pathname } = useLocation();
  if (pathname === HOME_PATH && shouldWaitForSession()) return <SessionCheckScreen />;
  if (pathname === SIGN_IN_PATH) return <SignInLoadingScreen />;
  return (
    <WhenSlow>
      <LoadingStatus className={matchPath(TRIAL_ROUTE, pathname) ? '[--loading-color:var(--color-saved-set)]' : ''}>
        Loading…
      </LoadingStatus>
    </WhenSlow>
  );
}

/** Run after the route mounts so account verification can start before requesting these bundles. */
function PreloadCollectionPage() {
  const { pathname, search } = useLocation();
  useEffect(() => {
    if (!shouldWaitForSession()) return;
    const params = new URLSearchParams(search);
    if (matchPath(LIBRARY_PATH, pathname) && !(params.get('shelf') === 'saved' && params.has('set')))
      preload(preloadLibraryPage);
    const deckId = matchPath(DECK_ROUTE, pathname)?.params.deckId;
    if (deckId && isPositiveLongId(deckId)) preload(preloadDeckContent);
  }, [pathname, search]);
  return null;
}

function StudyLoadingHeading() {
  return useMatch(PRACTICE_ROUTE) ? <PracticeLoadingHeading /> : <ReviewHeading />;
}

function PracticeLoadingHeading() {
  return <StudySessionHeading kind="loading" title="Practice" action={null} />;
}

function DeferredReview({ includeNew }: Readonly<{ includeNew?: boolean }>) {
  const { reviewHeader } = useOutletContext<{ reviewHeader: HTMLElement | null }>();
  const loaded = useReviewPage();
  if (!loaded) {
    return (
      <div className="review-flow pb-4 sm:pb-6">
        {reviewHeader ? createPortal(<ReviewHeading />, reviewHeader) : <ReviewHeading />}
        <WhenSlow>
          <LoadingPlaceholder kind="study">Loading your cards…</LoadingPlaceholder>
        </WhenSlow>
      </div>
    );
  }
  if ('error' in loaded) throw loaded.error;
  return createElement(loaded.component, { includeNew });
}

function DeferredPractice() {
  const { reviewHeader } = useOutletContext<{ reviewHeader: HTMLElement | null }>();
  const gateway = useDeckGateway();
  const loaded = usePracticePage();
  if (!loaded) {
    return (
      <div className="review-flow pb-4 sm:pb-6">
        {reviewHeader ? createPortal(<PracticeLoadingHeading />, reviewHeader) : <PracticeLoadingHeading />}
        <WhenSlow>
          <LoadingPlaceholder kind="study">Loading your cards…</LoadingPlaceholder>
        </WhenSlow>
      </div>
    );
  }
  if ('error' in loaded) throw loaded.error;
  return createElement(loaded.component, { gateway });
}

function DeferredWorkspacePage({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <Suspense
      fallback={
        <WorkspacePage title={title} focusHeading={false}>
          <WhenSlow>
            <LoadingStatus>Loading this page…</LoadingStatus>
          </WhenSlow>
        </WorkspacePage>
      }
    >
      {children}
    </Suspense>
  );
}

/**
 * Opens each new page at the top, as a fresh screen should. Where the window itself scrolls
 * (desktop and short screens), the browser would otherwise keep the old page's position. Only a
 * change of page or section counts. Section targets are scrolled after React renders them.
 */
function ScrollOnNavigation() {
  const { pathname, hash, search } = useLocation();
  const lastAddress = useRef<{ pathname: string; hash: string } | null>(null);
  useEffect(() => preloadNextPage({ pathname, search }), [pathname, search]);
  useLayoutEffect(() => {
    const address = { pathname, hash };
    const stays = lastAddress.current !== null && keepsScrollPosition(lastAddress.current, address);
    lastAddress.current = address;
    if (stays) return;
    if (hash !== '' && hash !== RECOVERY_EMAIL_HASH) {
      document.getElementById(hash.slice(1))?.scrollIntoView();
    } else {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    }
  }, [pathname, hash]);
  return null;
}

// Chrome on Android shares a page's canonical link instead of its address, so the link the server
// wrote for the first page must not outlive it.
function DropCanonicalLinkAfterNavigation() {
  const { pathname } = useLocation();
  const firstPathname = useRef(pathname);
  useEffect(() => {
    if (pathname !== firstPathname.current) document.querySelector('link[rel="canonical"]')?.remove();
  }, [pathname]);
  return null;
}
