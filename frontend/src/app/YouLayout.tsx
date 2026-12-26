import { Suspense } from 'react';
import { Link, Outlet, useMatch, useOutletContext } from 'react-router';
import { ACCOUNT_PATH, ACES_PATH } from '../shared/navigation/paths';
import { LoadingStatus } from '../shared/ui/LoadingFeedback';
import { segmentedControl, segmentedOption } from '../shared/ui/SegmentedChoice';
import { WhenSlow } from '../shared/ui/WhenSlow';
import { WorkspacePage } from '../shared/ui/WorkspacePage';

const views = [
  { to: ACES_PATH, label: 'Wins' },
  { to: ACCOUNT_PATH, label: 'Account' },
];

/** Keeps the title and the switch in place while the view under them changes. */
export function YouLayout() {
  const account = useOutletContext();
  const current = useMatch(ACCOUNT_PATH) ? ACCOUNT_PATH : ACES_PATH;
  return (
    <WorkspacePage
      title="You"
      className="settings-page"
      pinnedHeader
      headingAction={
        <nav aria-label="You" className={`${segmentedControl} grid grid-cols-2 sm:-my-2`}>
          {views.map(({ to, label }) => (
            <Link
              key={to}
              to={to}
              // Account can have a hash that this link lacks, and Back would then stop at Account twice.
              replace={to === current}
              aria-current={to === current ? 'page' : undefined}
              className={`pressable ${segmentedOption} px-4`}
            >
              {label}
            </Link>
          ))}
        </nav>
      }
    >
      <Suspense
        key={current}
        fallback={
          <WhenSlow>
            <LoadingStatus>Loading this page…</LoadingStatus>
          </WhenSlow>
        }
      >
        <Outlet context={account} />
      </Suspense>
    </WorkspacePage>
  );
}
