import { useRef, type MouseEvent, type ReactNode } from 'react';
import { BookOpen, House, LibraryBig, Trophy, UserRound } from 'lucide-react';
import { Link, matchPath, useLocation, useMatch, useNavigate, useSearchParams } from 'react-router';
import {
  ACCOUNT_PATH,
  ACES_PATH,
  DECK_ROUTE,
  HELP_PATH,
  LIBRARY_PATH,
  NEW_DECK_PATH,
  PASTE_CARDS_ROUTE,
  PUBLISHED_PATH,
  RECENTLY_DELETED_PATH,
  TODAY_PATH,
  savedSetListParams,
} from '../navigation/paths';
import { routeState } from '../navigation/routeState';
import { HomeLink } from './HeaderLinks';
import { SkipToContent } from './LayoutParts';
import { NavigationLink } from './NavigationLink';
import { PinnedFill } from './PinnedFill';
import { useSoftwareKeyboardOpen } from './useSoftwareKeyboard';
import { WorkspaceHelpLink } from './WorkspaceHelpLink';

type WorkspaceLayoutProps = {
  children: ReactNode;
  navigationDisabled?: boolean;
  onTabWhileChecking?: (path: string) => void;
};

const destinations = [
  { to: TODAY_PATH, label: 'Today', icon: House },
  { to: LIBRARY_PATH, label: 'Library', icon: LibraryBig },
  { to: PUBLISHED_PATH, label: 'Browse', icon: BookOpen },
  { to: ACES_PATH, label: 'Wins', icon: Trophy },
  { to: ACCOUNT_PATH, label: 'Account', icon: UserRound },
];

function navigationLink(isCurrent: boolean) {
  return `workspace-link pressable ${isCurrent ? 'bg-accent-soft text-accent-strong' : 'text-muted'}`;
}

/** Paste keeps the brand header on tablets, like the deck page it opens from. */
function compactHeader(onEveryScreen: boolean, onPhonesOnly: boolean) {
  if (onEveryScreen) return true;
  return onPhonesOnly ? 'phone' : undefined;
}

export function WorkspaceLayout({
  children,
  navigationDisabled = false,
  onTabWhileChecking,
}: Readonly<WorkspaceLayoutProps>) {
  const workspace = useRef<HTMLDivElement>(null);
  const keyboardOpen = useSoftwareKeyboardOpen(workspace);
  const today = useMatch(TODAY_PATH);
  const deck = useMatch(DECK_ROUTE);
  const newDeck = useMatch(NEW_DECK_PATH);
  const pasteCards = useMatch(PASTE_CARDS_ROUTE);
  const recentlyDeleted = useMatch(RECENTLY_DELETED_PATH);
  const library = useMatch(LIBRARY_PATH);
  const wins = useMatch(ACES_PATH);
  const account = useMatch(ACCOUNT_PATH);
  const published = useMatch(PUBLISHED_PATH);
  const help = useMatch(HELP_PATH);
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const savedSet = library && params.get('shelf') === 'saved' && params.has('set');
  const libraryShelf = library && !savedSet;
  const mainTab = Boolean(today || libraryShelf || published || wins || account);
  const compact = mainTab || help !== null;
  const hasPhoneLibraryBack = (deck !== null && newDeck === null) || savedSet || recentlyDeleted !== null;
  const backTo = savedSet ? `${LIBRARY_PATH}?${savedSetListParams(params)}` : LIBRARY_PATH;
  const backState = savedSet ? routeState(location) : undefined;
  const openAfterCheck = (to: string) => (event: MouseEvent<HTMLAnchorElement>) => {
    if (!onTabWhileChecking || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    event.preventDefault();
    onTabWhileChecking(to);
  };
  function goBack(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    if (onTabWhileChecking) {
      openAfterCheck(backTo)(event);
    } else if (backState?.fromSavedSetList) {
      event.preventDefault();
      void navigate(-1);
    }
  }
  return (
    <div ref={workspace} className="workspace-container">
      <SkipToContent />
      <div
        className="workspace-layout"
        data-compact={compactHeader(compact, newDeck !== null || pasteCards !== null)}
        data-main-tab={mainTab || undefined}
        data-saved-set={savedSet || undefined}
        data-heading-help={Boolean(today || published || wins || account) || undefined}
        data-pinned-on-laptops={Boolean(wins || account) || undefined}
        data-help-page={Boolean(help) || undefined}
        data-typing={keyboardOpen || undefined}
      >
        <div className="workspace-panel">
          <header className="workspace-chrome page-gutters">
            <div
              className={hasPhoneLibraryBack ? 'workspace-brand workspace-brand-replaced-by-back' : 'workspace-brand'}
            >
              <HomeLink to={TODAY_PATH} compact />
              <PinnedFill />
            </div>
            {hasPhoneLibraryBack && (
              <NavigationLink
                to={backTo}
                state={backState && { previousCursors: backState.previousCursors }}
                back
                aria-label="Back to Library"
                className="workspace-back"
                inert={navigationDisabled}
                onClick={goBack}
              >
                Library
              </NavigationLink>
            )}
            <nav aria-label="Your workspace" className="workspace-navigation" inert={navigationDisabled}>
              {destinations.map(({ to, label, icon: Icon }) => {
                const isCurrent = matchPath({ path: to, end: false }, location.pathname) !== null;
                return (
                  <Link
                    key={to}
                    to={to}
                    // The page can have a hash that this link lacks, and Back would then stop at it twice.
                    replace={to === location.pathname && location.search === ''}
                    aria-label={label}
                    aria-current={isCurrent ? 'page' : undefined}
                    className={navigationLink(isCurrent)}
                    onClick={openAfterCheck(to)}
                  >
                    <span className="workspace-link-content">
                      <Icon aria-hidden="true" className="size-5 shrink-0" />
                      <span>{label}</span>
                    </span>
                  </Link>
                );
              })}
            </nav>
            <WorkspaceHelpLink />
            <PinnedFill />
          </header>
        </div>
        <main id="main-content" tabIndex={-1} className="workspace-content page-gutters @container outline-none">
          <div className="mx-auto w-full">{children}</div>
        </main>
      </div>
    </div>
  );
}
