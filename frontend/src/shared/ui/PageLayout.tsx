import type { ReactNode } from 'react';
import { headerRow, publicPageColumn, SkipToContent } from './LayoutParts';

type PageLayoutProps = {
  top: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
};

/** Reading and browsing use document scrolling, with actions following their content. */
export function PageLayout({ top, actions, children }: Readonly<PageLayoutProps>) {
  return (
    <div className="public-page-surface @container">
      <SkipToContent />
      <header className={`${publicPageColumn} ${headerRow} public-page-header phone-page-header gap-y-2`}>{top}</header>
      <main
        id="main-content"
        tabIndex={-1}
        className={`${publicPageColumn} public-page-content screen-enter @container flex flex-col outline-none`}
      >
        {children}
        {actions && <div className="public-page-actions">{actions}</div>}
      </main>
    </div>
  );
}
