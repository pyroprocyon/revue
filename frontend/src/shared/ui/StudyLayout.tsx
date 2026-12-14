import type { ReactNode } from 'react';
import { headerRow, publicPageColumn, readingColumn, readingHeader, SkipToContent } from './LayoutParts';
import { PublicPageSurface, useSoftPageFraming } from './PublicPageSurface';
import { PinnedFill } from './PinnedFill';

/** Focused practice fills a phone when content fits, and grows with long or enlarged text. */
export function StudyLayout({
  top,
  children,
  trial,
}: Readonly<{ top: ReactNode; children: ReactNode; trial?: boolean }>) {
  useSoftPageFraming();
  const header = trial ? `${publicPageColumn} ${headerRow}` : readingHeader;
  const layoutClass = 'study-layout flex min-h-[var(--page-height)] flex-col';
  const content = (
    <>
      <SkipToContent />
      <header className={`${header} phone-page-header pt-[max(0.75rem,var(--reading-header-inset))] sm:pb-4`}>
        {top}
        <PinnedFill />
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className={`${trial ? publicPageColumn : readingColumn} flex flex-1 flex-col pb-[max(1rem,var(--phone-bottom-inset))] outline-none sm:flex-none`}
      >
        {children}
      </main>
    </>
  );
  return (
    <div className="workspace-container">
      {trial ? (
        <PublicPageSurface className={`${layoutClass} public-trial-layout`}>{content}</PublicPageSurface>
      ) : (
        <div className={layoutClass}>{content}</div>
      )}
    </div>
  );
}
