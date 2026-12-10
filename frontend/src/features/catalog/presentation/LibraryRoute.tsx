import { useCallback, useEffect, useState } from 'react';
import { useLocation, useOutletContext, useSearchParams } from 'react-router';
import { LibraryFailure, type ReviewGroup } from '../application/library';
import { libraryShelfQuery } from '../../../shared/http/collectionReadPaths';
import { useDecks, useSavedSetCards, useSearchesLoadedCards } from './useDecks';
import { savedReviewerCardQuery, useSavedCardFilter, useSavedSet, useSavedSets } from './useSavedSets';
import { useUrlSearch } from './useUrlSearch';
import { libraryKeys } from '../../../shared/cache/queryKeys';
import type { LibraryBrowsing } from './LibraryBrowsingLayout';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { LIBRARY_PATH, isPositiveLongId, savedSetListParams } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { SavedSetDetails, SavedSetLoadFeedback } from './SavedReviewerContent';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { TOAST_DURATION_MS } from '../../../shared/ui/toast';
import { routeState } from '../../../shared/navigation/routeState';

const { usePageModule: useLibraryPage, preload: preloadLibraryPage } = pageModule(() =>
  import('./LibraryPage').then(({ LibraryPage }) => LibraryPage),
);
const { usePageModule: useSavedReviewerBrowser, preload: preloadSavedSetBrowser } = pageModule(() =>
  import('./SavedSetBrowser').then(({ SavedSetBrowser }) => SavedSetBrowser),
);

export { preloadLibraryPage, preloadSavedSetBrowser };

export type LibraryRouteData = ReturnType<typeof useLibraryRouteData>;

export function LibraryRoute() {
  const { username } = useOutletContext<LibraryBrowsing>();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const { after, group } = libraryShelfQuery(params);
  const data = useLibraryRouteData(username, params, after, group);
  const view = useLibraryPage(!data.browsingSet);
  const { removed, setRemoved } = useRemovalNotice(data.browsingSet);
  function onRemoved(title: string, restoreFocus: boolean) {
    setRemoved({ title, restoreFocus });
    setParams(savedSetListParams(params), {
      replace: true,
      state: { previousCursors: routeState(location).previousCursors },
    });
  }
  const waitingForShelves =
    !data.browsingSet && (data.library.isPending || (after === undefined && data.decks.isPending));
  const showLoading = useFirstLoadNotice((!view && !data.browsingSet) || waitingForShelves || data.linkedSet.loading);
  if (data.signedOut) return <SessionExpiredRedirect returnTo={LIBRARY_PATH + location.search} />;
  if (view) {
    if ('error' in view) throw view.error;
    const LibraryPage = view.component;
    return <LibraryPage data={data} showLoading={showLoading} removed={Boolean(removed)} onRemoved={onRemoved} />;
  }
  if (data.browsingSet) {
    const { linkedSet } = data;
    return (
      <WorkspacePage className="library-page" focusHeading={false}>
        <div className="library-collections loading-reveal">
          {linkedSet.detail ? (
            <SavedSetDetails
              set={linkedSet.detail}
              linkedSet={linkedSet}
              showLoading={showLoading}
              username={username}
              backTo={`${LIBRARY_PATH}?${savedSetListParams(params)}`}
              onRemoved={onRemoved}
            />
          ) : (
            <section aria-labelledby="saved-sets-heading">
              <h2 id="saved-sets-heading" className="sr-only">
                Saved reviewers
              </h2>
              <SavedSetLoadFeedback
                selectedSet={linkedSet.selected}
                unavailable={linkedSet.unavailable}
                showNotice={showLoading && linkedSet.loadingDetail}
              />
            </section>
          )}
        </div>
      </WorkspacePage>
    );
  }
  return (
    <WorkspacePage title="Library" focusHeading={false}>
      {showLoading && (
        <LoadingPlaceholder kind="collection" blue={params.get('shelf') === 'saved'}>
          Loading your Library…
        </LoadingPlaceholder>
      )}
    </WorkspacePage>
  );
}

function useLibraryRouteData(username: string, params: URLSearchParams, after: string | undefined, group: ReviewGroup) {
  const linkedId = params.get('shelf') === 'saved' ? params.get('set') : null;
  const browsingSet = linkedId !== null;
  const library = useSavedSets(username, after, group, !browsingSet);
  const decks = useDecks(username, after === undefined && !browsingSet);
  const linkedSet = useLinkedSavedSet(username, linkedId, library, savedReviewerCardQuery(params));
  const error = browsingSet ? linkedSet.selected.error : library.error;
  const signedOut = error instanceof LibraryFailure && error.reason === 'signed-out';
  return { group, browsingSet, library, decks, linkedSet, signedOut };
}

function useLinkedSavedSet(
  username: string,
  id: string | null,
  library: ReturnType<typeof useSavedSets>,
  cardQuery: ReturnType<typeof savedReviewerCardQuery>,
) {
  const listed = library.isPlaceholderData ? undefined : library.data?.items.find((set) => set.id === id);
  const validId = id !== null && isPositiveLongId(id);
  const needsDetail = validId && !listed;
  const selected = useSavedSet(username, id ?? '', needsDetail);
  const browser = useSavedReviewerBrowser(validId);
  const changeFilter = useSavedCardFilter();
  const writeCardQuery = useCallback((value: string) => changeFilter('cardQuery', value), [changeFilter]);
  const searchesLoadedCards = useSearchesLoadedCards(libraryKeys.cardPage, username, id ?? '');
  const search = useUrlSearch({
    scope: id ?? '',
    urlTerm: cardQuery.search,
    filtersInBrowser: searchesLoadedCards,
    writeUrl: writeCardQuery,
  });
  const shownAfter = search.term === cardQuery.search ? cardQuery.after : undefined;
  const cards = useSavedSetCards(username, id ?? '', { ...cardQuery, search: search.term, after: shownAfter }, validId);
  const detail = listed ?? selected.data;
  const loadingDetail = needsDetail && selected.isPending;
  return {
    selected,
    detail,
    browser,
    cards,
    search: { ...search, searchesLoadedCards },
    loadingDetail,
    loading: loadingDetail || (detail !== undefined && (browser === undefined || cards.isPending)),
    unavailable: !validId || (selected.error instanceof LibraryFailure && selected.error.reason === 'unavailable'),
  };
}

function useRemovalNotice(browsingSet: boolean) {
  const [removed, setRemoved] = useState<{ title: string; restoreFocus: boolean } | null>(null);
  useToastFeedback(
    'info',
    removed && !browsingSet ? `Removed “${removed.title}” from your Library. Your progress is kept.` : null,
    { focusTitle: removed?.restoreFocus },
  );
  useEffect(() => {
    if (!removed || browsingSet) return;
    const timer = window.setTimeout(() => setRemoved(null), TOAST_DURATION_MS);
    return () => window.clearTimeout(timer);
  }, [removed, browsingSet]);
  return { removed, setRemoved };
}
