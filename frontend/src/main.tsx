import '@fontsource-variable/inter/opsz.css';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, preloadWorkspacePage } from './app/App';
import { createBrowserHistory } from 'history';
import { WorkspaceRouter } from './shared/navigation/WorkspaceRouter';
import { watchPhoneInstall } from './features/account/presentation/homeScreenInstall';
import { watchKeyboardDismissal } from './app/keyboardDismissal';
import { watchReturnToApp } from './app/appReturn';
import { watchTouchFocus } from './app/touchFocus';
import { retryLostStylesheets, watchPagePreloadErrors } from './shared/navigation/pageLoads';
import { watchForAppUpdates } from './shared/navigation/appUpdate';
import { forgetEndedSignIn } from './shared/navigation/signedInHint';
import { noteLandingPage } from './shared/funnel/stepCounts';
import { createQueryClient } from './shared/cache/queryClient';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('index.html has no #root element');
}

document.documentElement.toggleAttribute('data-android-phone', /Android.*Mobile/i.test(navigator.userAgent));
watchPhoneInstall();
watchTouchFocus();
watchKeyboardDismissal();
watchReturnToApp();
watchPagePreloadErrors();
forgetEndedSignIn();
preloadWorkspacePage(window.location);
noteLandingPage(window.location);
const queryClient = createQueryClient();
const history = createBrowserHistory();
watchForAppUpdates(history);
retryLostStylesheets(history);

createRoot(rootElement).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <WorkspaceRouter history={history}>
        <App />
      </WorkspaceRouter>
    </QueryClientProvider>
  </StrictMode>,
);
