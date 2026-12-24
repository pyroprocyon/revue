import { useCallback, useEffect, useState } from 'react';
import { useShowsLatestLocation } from '../../../shared/navigation/navigationHistory';
import { useHasUnsavedDeckChanges, useReadDeckDrafts } from './deckDrafts';

export const SERVER_SEARCH_DELAY_MS = 300;

// WebKit refuses more than 100 URL writes in 10 seconds, so a typed search reaches the URL after typing pauses.
const URL_WRITE_DELAY_MS = 300;

type UrlSearch = {
  scope: string;
  urlTerm: string;
  filtersInBrowser: boolean;
  writeUrl: (term: string, cleared: boolean) => void;
};

export function useUrlSearch({ scope, urlTerm, filtersInBrowser, writeUrl }: UrlSearch) {
  const [typed, setTyped] = useState({ scope, urlTerm, term: urlTerm, written: null as string | null });
  const hasCurrentDrafts = useReadDeckDrafts();
  const hasDrafts = useHasUnsavedDeckChanges();
  const showsLatestLocation = useShowsLatestLocation();
  let { term } = typed;
  if (typed.scope !== scope || typed.urlTerm !== urlTerm) {
    const ownWrite = typed.scope === scope && typed.written === urlTerm;
    term = ownWrite ? typed.term : urlTerm;
    setTyped({ scope, urlTerm, term, written: null });
  }

  // The unsaved-changes guard holds every URL change, so the URL waits until edits are saved or discarded.
  useEffect(() => {
    if (term === urlTerm || hasDrafts) return;
    const timer = window.setTimeout(() => {
      if (hasCurrentDrafts?.() || !showsLatestLocation()) return;
      setTyped((current) => ({ ...current, written: term }));
      writeUrl(term, false);
    }, URL_WRITE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [hasCurrentDrafts, hasDrafts, showsLatestLocation, term, urlTerm, writeUrl]);

  const onSearch = useCallback(
    (value: string) => {
      if (filtersInBrowser) setTyped((current) => ({ ...current, term: value }));
      else writeUrl(value, false);
    },
    [filtersInBrowser, writeUrl],
  );
  const onClearSearch = useCallback(() => {
    setTyped((current) => ({ ...current, term: '' }));
    writeUrl('', true);
  }, [writeUrl]);
  return { term, onSearch, onClearSearch };
}
