import { createContext, useContext, type ReactNode } from 'react';

const FramingSharedContext = createContext(false);

function PageFraming() {
  return <div className="page-framing" aria-hidden="true" />;
}

export function SharedPageFraming({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="page-framing-scope">
      <PageFraming />
      <FramingSharedContext value={true}>{children}</FramingSharedContext>
    </div>
  );
}

export function PublicPageSurface({ className, children }: Readonly<{ className: string; children: ReactNode }>) {
  const framingShared = useContext(FramingSharedContext);
  return (
    <div className={`public-page-surface ${className}`}>
      {!framingShared && <PageFraming />}
      {children}
    </div>
  );
}
