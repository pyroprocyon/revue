import { type History, type Transition, type Update } from 'history';
import {
  createContext,
  useContext,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { NavigationType, Router, useLocation } from 'react-router';
import { ReloadingPageStatus, RouteErrorBoundary, RouteErrorPage } from '../ui/RouteError';
import { onUpdateReload, updateReloadStarted } from './appUpdate';

const NavigationHistory = createContext<History | null>(null);
const navigationTypes = { POP: NavigationType.Pop, PUSH: NavigationType.Push, REPLACE: NavigationType.Replace };

export function WorkspaceRouter({ history, children }: Readonly<{ history: History; children: ReactNode }>) {
  const [state, setState] = useState<Update>({ location: history.location, action: history.action });
  useLayoutEffect(() => history.listen(setState), [history]);
  const reloading = useSyncExternalStore(onUpdateReload, updateReloadStarted);
  return (
    <NavigationHistory value={history}>
      <Router location={state.location} navigationType={navigationTypes[state.action]} navigator={history}>
        <RouteErrorBoundary resetKey={state.location.key} fallback={<RouteErrorPage />}>
          {reloading ? <ReloadingPageStatus /> : children}
        </RouteErrorBoundary>
      </Router>
    </NavigationHistory>
  );
}

export function useIsStillOnWorkspacePage() {
  const history = useContext(NavigationHistory);
  const { pathname } = useLocation();
  return () => history?.location.pathname === pathname;
}

export function useWorkspaceBlocker(enabled: boolean, hasDrafts: () => boolean) {
  const history = useContext(NavigationHistory);
  const [pending, setPending] = useState<Transition | null>(null);
  const replay = useRef<((transition: Transition) => void) | undefined>(undefined);
  useLayoutEffect(() => {
    if (!history || !enabled) return;
    const currentHistory = history;
    let stopBlocking: () => void;
    let stopWaiting: (() => void) | undefined;
    function continueNavigation(transition: Transition) {
      // A blocked transition must be retried with its blocker removed, including a browser Back.
      stopBlocking();
      stopWaiting = currentHistory.listen(() => {
        stopWaiting?.();
        stopWaiting = undefined;
        if (hasDrafts()) stopBlocking = currentHistory.block(onBlocked);
      });
      transition.retry();
    }
    function onBlocked(transition: Transition) {
      if (hasDrafts()) setPending(transition);
      else continueNavigation(transition);
    }
    replay.current = continueNavigation;
    stopBlocking = history.block(onBlocked);
    return () => {
      replay.current = undefined;
      stopWaiting?.();
      stopBlocking();
    };
  }, [history, enabled, hasDrafts]);
  return {
    pending,
    reset: () => setPending(null),
    proceed() {
      setPending(null);
      if (pending) replay.current?.(pending);
    },
  };
}
