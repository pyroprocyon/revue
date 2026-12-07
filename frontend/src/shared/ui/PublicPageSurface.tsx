import { createContext, useContext, type ReactNode } from 'react';

const SharedPageFramingContext = createContext(false);

function PageFraming() {
  return <div className="page-framing" aria-hidden="true" />;
}

export function SharedPageFraming({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className="page-framing-scope">
      <PageFraming />
      <SharedPageFramingContext value={true}>{children}</SharedPageFramingContext>
    </div>
  );
}

export function PublicPageSurface({ className, children }: Readonly<{ className: string; children: ReactNode }>) {
  const framingShared = useContext(SharedPageFramingContext);
  return (
    <div className={`public-page-surface ${className}`}>
      {!framingShared && <PageFraming />}
      {children}
    </div>
  );
}
