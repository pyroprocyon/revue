import type { ReactNode } from 'react';

type PublicPageSurfaceProps = {
  className: string;
  children: ReactNode;
  softBackdrop?: boolean;
};

export function PublicPageSurface({ className, children, softBackdrop = false }: Readonly<PublicPageSurfaceProps>) {
  return (
    <div className={`public-page-surface ${className}`}>
      <div className="page-framing" data-page-framing={softBackdrop ? 'soft' : undefined} aria-hidden="true" />
      {children}
    </div>
  );
}
