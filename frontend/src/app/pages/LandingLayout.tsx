import type { ReactNode } from 'react';
import { publicPageColumn, SkipToContent } from '../../shared/ui/LayoutParts';
import { PublicPageSurface } from '../../shared/ui/PublicPageSurface';

export function LandingLayout({ top, children }: Readonly<{ top: ReactNode; children: ReactNode }>) {
  return (
    <PublicPageSurface className="landing-screen">
      <SkipToContent />
      <header className={`public-page-header landing-header ${publicPageColumn}`}>{top}</header>
      <main className={`landing-content ${publicPageColumn}`} id="main-content" tabIndex={-1}>
        {children}
      </main>
    </PublicPageSurface>
  );
}
