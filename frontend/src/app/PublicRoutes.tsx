import { createElement, type FunctionComponent } from 'react';
import { Navigate, Route, Routes, useSearchParams } from 'react-router';
import { safeAccountReturnPath } from '../features/account/application/account';
import { GuestRoute, PublicSessionLayout } from './PublicSessionLayout';
import { NotFoundPage } from './pages/NotFoundPage';
import { httpPublicContent } from '../features/catalog/infrastructure/httpPublicContent';
import { deferredPage } from '../shared/navigation/deferredPage';
import { pageModule } from '../shared/navigation/usePageModule';
import { LoadingStatus } from '../shared/ui/LoadingFeedback';
import { WhenSlow } from '../shared/ui/WhenSlow';
import { SessionCheckScreen } from '../shared/ui/MessageScreen';
import { usePublicSession } from '../shared/navigation/publicSession';
import { shouldWaitForSession } from '../shared/navigation/signedInHint';
import {
  HOME_PATH,
  HOW_IT_WORKS_PATH,
  HELP_PATH,
  SETS_PATH,
  SET_ROUTE,
  TRIAL_ROUTE,
  SIGN_IN_PATH,
  REGISTER_PATH,
  INVITE_PATH,
  SET_SHARE_ROUTE,
  JOIN_PATH,
  PRIVACY_PATH,
  TERMS_PATH,
  pathWithReturnTo,
} from '../shared/navigation/paths';

function deferredPublicPage<Props extends object>(load: () => Promise<FunctionComponent<Props>>) {
  const { usePageModule } = pageModule(load);
  return function PublicPage(props: Props) {
    const loaded = usePageModule();
    if (!loaded) {
      return (
        <WhenSlow>
          <LoadingStatus>Loading…</LoadingStatus>
        </WhenSlow>
      );
    }
    if ('error' in loaded) throw loaded.error;
    return createElement(loaded.component, props);
  };
}

const LandingPage = deferredPublicPage(() => import('./pages/LandingPage').then(({ LandingPage }) => LandingPage));

const SetPage = deferredPublicPage(() =>
  import('../features/catalog/presentation/SetPage').then(({ SetPage }) => SetPage),
);
const { Page: TrialPage, preload: loadTrialPage } = deferredPage(() =>
  import('../features/study/presentation/TrialPage').then(({ TrialPage }) => TrialPage),
);
const { Page: SetsPage } = deferredPage(() =>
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
const SignInPage = deferredPublicPage(() =>
  import('../features/account/presentation/AccountForm').then(({ AccountForm }) => AccountForm),
);
const { Page: PrivacyPage } = deferredPage(() =>
  import('../features/account/presentation/PrivacyPage').then(({ PrivacyPage }) => PrivacyPage),
);
const { Page: TermsPage } = deferredPage(() =>
  import('../features/account/presentation/TermsPage').then(({ TermsPage }) => TermsPage),
);

export function PublicRoutes() {
  return (
    <Routes>
      <Route element={<PublicSessionLayout />}>
        <Route path={HOME_PATH} element={<LandingRoute />} />
        <Route path={HOW_IT_WORKS_PATH} element={<HowItWorksPage />} />
        <Route path={HELP_PATH} element={<HelpPage />} />
        <Route path={SETS_PATH} element={<SetsPage />} />
        <Route path={SET_ROUTE} element={<SetPage preloadTrialPage={loadTrialPage} />} />
        <Route path={SET_SHARE_ROUTE} element={<SetPage preloadTrialPage={loadTrialPage} />} />
        <Route path={TRIAL_ROUTE} element={<TrialPage reader={httpPublicContent} />} />
        <Route element={<GuestRoute />}>
          <Route path={SIGN_IN_PATH} element={<SignInPage />} />
          <Route path={JOIN_PATH} element={<JoinPage />} />
          <Route path={INVITE_PATH} element={<LegacyInviteRedirect />} />
          <Route path={REGISTER_PATH} element={<RegisterPage />} />
        </Route>
        <Route path={PRIVACY_PATH} element={<PrivacyPage />} />
        <Route path={TERMS_PATH} element={<TermsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}

function LandingRoute() {
  const session = usePublicSession();
  return session === 'checking' && shouldWaitForSession() ? <SessionCheckScreen /> : <LandingPage />;
}

function LegacyInviteRedirect() {
  const [search] = useSearchParams();
  return <Navigate to={pathWithReturnTo(JOIN_PATH, safeAccountReturnPath(search.get('returnTo')))} replace />;
}
