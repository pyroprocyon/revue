import { createElement, type FunctionComponent, type ReactNode } from 'react';
import { Navigate, Route, Routes, useParams, useSearchParams } from 'react-router';
import { safeAccountReturnPath } from '../shared/navigation/accountReturnPath';
import { GuestRoute, PublicSessionLayout } from './PublicSessionLayout';
import { NotFoundPage } from './pages/NotFoundPage';
import { deferredPage } from '../shared/navigation/deferredPage';
import { pageModule } from '../shared/navigation/usePageModule';
import { LoadingStatus } from '../shared/ui/LoadingFeedback';
import { WhenSlow } from '../shared/ui/WhenSlow';
import { SessionCheckScreen, SignInLoadingScreen } from '../shared/ui/MessageScreen';
import { usePublicSession } from '../shared/navigation/publicSession';
import { shouldWaitForSession } from '../shared/navigation/signedInHint';
import { browserRoutes, isDeckLinkCode, JOIN_PATH, pathWithReturnTo } from '../shared/navigation/paths';
import { mountBrowserPages } from './browserPages';

function deferredPublicPage<Props extends object>(
  load: () => Promise<FunctionComponent<Props>>,
  loading: ReactNode = (
    <WhenSlow>
      <LoadingStatus>Loading…</LoadingStatus>
    </WhenSlow>
  ),
) {
  const { usePageModule } = pageModule(load);
  return function PublicPage(props: Props) {
    const loaded = usePageModule();
    if (!loaded) return loading;
    if ('error' in loaded) throw loaded.error;
    return createElement(loaded.component, props);
  };
}

const LandingPage = deferredPublicPage(() => import('./pages/LandingPage').then(({ LandingPage }) => LandingPage));

const SetPage = deferredPublicPage(() =>
  import('../features/catalog/presentation/SetPage').then(({ SetPage }) => SetPage),
);
const { Page: TrialPage, preload: loadTrialPage } = deferredPage(() =>
  import('./pages/TrialPage').then(({ TrialPage }) => TrialPage),
);
const SharedDeckPage = deferredPublicPage(() =>
  import('./pages/SharedDeckPage').then(({ SharedDeckPage }) => SharedDeckPage),
);
const { Page: SetsPage, preload: loadSetsPage } = deferredPage(() =>
  import('../features/catalog/presentation/SetsPage').then(({ SetsPage }) => SetsPage),
);
const { Page: HowItWorksPage } = deferredPage(() =>
  import('./pages/HowItWorksPage').then(({ HowItWorksPage }) => HowItWorksPage),
);
const { Page: HelpPage } = deferredPage(() => import('./pages/HelpPage').then(({ HelpPage }) => HelpPage));
const { Page: JoinPage } = deferredPage(() =>
  import('../features/account/presentation/JoinPage').then(({ JoinPage }) => JoinPage),
);
const { Page: RegisterPage } = deferredPage(() =>
  import('../features/account/presentation/RegisterPage').then(({ RegisterPage }) => RegisterPage),
);
const SignInPage = deferredPublicPage(
  () => import('../features/account/presentation/AccountForm').then(({ SignInPage }) => SignInPage),
  <SignInLoadingScreen />,
);
const { Page: ForgotPasswordPage } = deferredPage(() =>
  import('../features/account/presentation/ForgotPasswordPage').then(({ ForgotPasswordPage }) => ForgotPasswordPage),
);
const { Page: AccountDeletionPage } = deferredPage(() =>
  import('../features/account/presentation/AccountDeletionPage').then(({ AccountDeletionPage }) => AccountDeletionPage),
);
const { Page: PrivacyPage } = deferredPage(() =>
  import('../features/account/presentation/PrivacyPage').then(({ PrivacyPage }) => PrivacyPage),
);
const { Page: TermsPage } = deferredPage(() =>
  import('../features/account/presentation/TermsPage').then(({ TermsPage }) => TermsPage),
);
const { Page: DeckCheckPage } = deferredPage(() =>
  import('./pages/DeckCheckPage').then(({ DeckCheckPage }) => DeckCheckPage),
);

export function PublicRoutes() {
  return (
    <Routes>
      <Route element={<PublicSessionLayout />}>
        {mountBrowserPages(browserRoutes.publicPages, {
          home: <LandingRoute />,
          howItWorks: <HowItWorksPage preloadSetsPage={loadSetsPage} />,
          help: <HelpPage />,
          sets: <SetsPage />,
          setPreview: <SetPage preloadTrialPage={loadTrialPage} />,
          sharedSet: <SharedLinkPage />,
          trial: <TrialPage />,
          forgotPassword: <ForgotPasswordPage />,
          privacy: <PrivacyPage />,
          terms: <TermsPage />,
          deckCheck: <DeckCheckPage />,
        })}
        <Route element={<GuestRoute />}>
          {mountBrowserPages(browserRoutes.guestPages, {
            signIn: <SignInPage />,
            join: <JoinPage />,
            invite: <LegacyInviteRedirect />,
            register: <RegisterPage />,
            accountDeletion: <AccountDeletionPage />,
          })}
        </Route>
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

function SharedLinkPage() {
  const { shareCode = '' } = useParams();
  return isDeckLinkCode(shareCode) ? <SharedDeckPage /> : <SetPage preloadTrialPage={loadTrialPage} />;
}

function LandingRoute() {
  const session = usePublicSession();
  return session === 'checking' && shouldWaitForSession() ? <SessionCheckScreen /> : <LandingPage />;
}

function LegacyInviteRedirect() {
  const [search] = useSearchParams();
  return <Navigate to={pathWithReturnTo(JOIN_PATH, safeAccountReturnPath(search.get('returnTo')))} replace />;
}
