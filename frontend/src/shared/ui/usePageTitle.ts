import { useEffect } from 'react';

const APP_TITLE = 'Revue';

export function usePageTitle(pageName: string | undefined) {
  useEffect(() => {
    // The server already wrote this page's title into the first response, so an unknown name keeps it.
    if (pageName !== undefined) document.title = `${pageName} · ${APP_TITLE}`;
    return () => {
      document.title = APP_TITLE;
    };
  }, [pageName]);
}
