import type { ReactNode } from 'react';
import { publicPageColumn, SkipToContent } from '../../shared/ui/LayoutParts';

export function LandingLayout({ top, children }: Readonly<{ top: ReactNode; children: ReactNode }>) {
  return (
    <div className="public-page-surface landing-screen">
      <SkipToContent />
      <header className={`landing-header ${publicPageColumn}`}>{top}</header>
      <main className={`landing-content ${publicPageColumn}`} id="main-content" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
