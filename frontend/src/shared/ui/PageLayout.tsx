import type { ReactNode } from 'react';
import { readingColumn, SkipToContent } from './LayoutParts';

type PageLayoutProps = {
  top: ReactNode;
  actions?: ReactNode;
  compactOnDesktop?: boolean;
  children: ReactNode;
};

/** Reading and browsing use document scrolling, with actions following their content. */
export function PageLayout({ top, actions, compactOnDesktop, children }: Readonly<PageLayoutProps>) {
  return (
    <div className={`@container min-h-[var(--page-height)] sm:pt-4 ${compactOnDesktop ? 'compact-page-layout' : ''}`}>
      <SkipToContent />
      <header
        className={`${readingColumn} phone-page-header flex min-h-14 shrink-0 flex-wrap items-center gap-x-3 gap-y-2 pt-[var(--reading-header-inset)]`}
      >
        {top}
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className={`${readingColumn} screen-enter @container flex flex-col pb-[max(1.5rem,env(safe-area-inset-bottom))] outline-none`}
      >
        {children}
        {actions && <div className="pt-3">{actions}</div>}
      </main>
    </div>
  );
}
