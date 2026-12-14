import { createContext, useCallback, useContext, useLayoutEffect, useState, type ReactNode } from 'react';

type SoftenWhileMounted = () => () => void;

const SharedPageFramingContext = createContext<SoftenWhileMounted | null>(null);
const PageFramingSoftContext = createContext(false);

function PageFraming({ soft = false }: Readonly<{ soft?: boolean }>) {
  return <div className="page-framing" data-page-framing={soft ? 'soft' : undefined} aria-hidden="true" />;
}

export function SharedPageFraming({ children }: Readonly<{ children: ReactNode }>) {
  const [softScreens, setSoftScreens] = useState(0);
  const softenWhileMounted = useCallback<SoftenWhileMounted>(() => {
    setSoftScreens((count) => count + 1);
    return () => setSoftScreens((count) => count - 1);
  }, []);
  return (
    <div className="page-framing-scope">
      <PageFraming soft={softScreens > 0} />
      <SharedPageFramingContext value={softenWhileMounted}>
        <PageFramingSoftContext value={softScreens > 0}>{children}</PageFramingSoftContext>
      </SharedPageFramingContext>
    </div>
  );
}

export function usePageFramingSoft() {
  return useContext(PageFramingSoftContext);
}

export function useSoftPageFraming() {
  const softenWhileMounted = useContext(SharedPageFramingContext);
  useLayoutEffect(() => softenWhileMounted?.(), [softenWhileMounted]);
}

export function PublicPageSurface({ className, children }: Readonly<{ className: string; children: ReactNode }>) {
  const framingShared = useContext(SharedPageFramingContext) !== null;
  return (
    <div className={`public-page-surface ${className}`}>
      {!framingShared && <PageFraming />}
      {children}
    </div>
  );
}
