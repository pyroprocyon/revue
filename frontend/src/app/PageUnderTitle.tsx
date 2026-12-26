import { Suspense, type ReactNode } from 'react';
import { LoadingStatus } from '../shared/ui/LoadingFeedback';
import { WhenSlow } from '../shared/ui/WhenSlow';
import { WorkspacePage } from '../shared/ui/WorkspacePage';

/** Keeps the title in place while the page under it downloads. */
export function PageUnderTitle({ title, children }: Readonly<{ title: string; children: ReactNode }>) {
  return (
    <WorkspacePage key={title} title={title} className="settings-page" pinnedHeader>
      <Suspense
        fallback={
          <WhenSlow>
            <LoadingStatus>Loading this page…</LoadingStatus>
          </WhenSlow>
        }
      >
        {children}
      </Suspense>
    </WorkspacePage>
  );
}
