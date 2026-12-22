import { createContext, useContext, type ReactNode } from 'react';
import { useMatch } from 'react-router';
import { TODAY_PATH } from '../navigation/paths';

const FramingSharedContext = createContext(false);

function PageFraming() {
  return <div className="page-framing" aria-hidden="true" />;
}

export function SharedPageFraming({ children }: Readonly<{ children: ReactNode }>) {
  const onToday = useMatch(TODAY_PATH) !== null;
  return (
    <div className="page-framing-scope" data-rings-below-path={onToday || undefined}>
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
