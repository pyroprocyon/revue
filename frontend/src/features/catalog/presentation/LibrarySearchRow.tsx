import type { ReactNode } from 'react';
import { PinnedFill } from '../../../shared/ui/PinnedFill';

export function LibrarySearchRow({ children }: Readonly<{ children?: ReactNode }>) {
  return (
    <div className="library-search-row">
      {children && <div className="library-search-controls">{children}</div>}
      <PinnedFill />
    </div>
  );
}
