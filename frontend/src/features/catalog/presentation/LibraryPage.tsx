import { SegmentedChoice } from '../../../shared/ui/SegmentedChoice';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useLocation, useOutletContext, useSearchParams } from 'react-router';
import { useEffect, useRef, useState, type RefObject } from 'react';
import type { useSavedSet, useSavedSets } from './useSavedSets';
import type { LibraryRouteData } from './LibraryRoute';
import type { LibraryBrowsing } from './LibraryBrowsingLayout';
import { CreateDeckLink, MyDecks } from './MyDecks';
import type { useDecks } from './useDecks';
import { SavedSets } from './SavedSets';
import { savedSetListParams } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { PageControls } from '../../../shared/ui/PageControls';
import { usePageCursor } from '../../../shared/navigation/usePageCursor';
import { secondaryButton } from '../../../shared/ui/buttonStyles';
import { LoadingPlaceholder, LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { TOAST_DURATION_MS } from '../../../shared/ui/toast';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { CollectionStackContext } from './useCollectionLayoutVisible';
import { CollectionLayoutSwitch } from './CollectionLayoutSwitch';

export function LibraryPage({ data, showLoading }: Readonly<{ data: LibraryRouteData; showLoading: boolean }>) {
  const profile = useOutletContext<LibraryBrowsing>();
  const { cursor: after, previousPage, nextPage } = usePageCursor();
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const { group, browsingSet, library, decks, linkedSet } = data;
  const firstPage = after === undefined;
  const shelf = params.get('shelf');
  const savedShelfButton = useRef<HTMLButtonElement>(null);
  const { removed, setRemoved } = useRemovalNotice(browsingSet);
  const { libraryStack: stack, setLibraryStack: setStack } = profile;
  const [managingMyDecks, setManagingMyDecks] = useState(false);
  const [managingSaved, setManagingSaved] = useState(false);
  const nextCursor = library.data?.nextCursor;
  const counts = library.data?.counts;
  const savedCount = counts ? counts.active + counts.paused : library.data?.items.length;
  const showCollections = managingSaved || showLibraryCollections(shelf, firstPage, library.isFetched, savedCount);
  const deckCount = decks.data?.length;
  const nothingFollowsDecks = savedCount === 0 && !removed;
  const defaultToSaved = managingSaved || (deckCount === 0 && !managingMyDecks);
  const saved = browsingSet || isSavedShelf(shelf, firstPage, showCollections, defaultToSaved);
  const showCreate = saved || (firstPage && Boolean(deckCount));
  const showLayout = saved ? (library.data?.items.length ?? 0) > 1 : Boolean(deckCount);
  const loadingShelf =
    !browsingSet && firstPage && !removed && isLoadingLibraryShelf(shelf, saved, defaultToSaved, decks, library);
  const showLinkedSetNotice = showLoading && linkedSet.loadingDetail;
  function chooseShelf(value: string) {
    if (value !== 'saved') setManagingSaved(false);
    const next = new URLSearchParams();
    next.set('shelf', value);
    if (group === 'paused') next.set('setStatus', group);
    setParams(next, { replace: true });
  }
  function showRemoval(title: string, restoreFocus: boolean) {
    setRemoved({ title, restoreFocus });
    setParams(savedSetListParams(params), {
      replace: true,
      state: { previousCursors: routeState(location).previousCursors },
    });
  }
  return (
    <WorkspacePage
      title={browsingSet ? undefined : 'Library'}
      className="library-page"
      headingAction={
        !browsingSet &&
        showCreate && (
          <div className="flex min-w-0 flex-wrap items-center justify-end gap-3">
            {showLayout && <CollectionLayoutSwitch stack={stack} onChange={setStack} />}
            <CreateDeckLink />
          </div>
        )
      }
      headerControls={
        !browsingSet &&
        showCollections && (
          <CollectionControls
            saved={saved}
            onShelfChange={chooseShelf}
            savedButton={savedShelfButton}
            deckCount={deckCount}
            savedCount={counts && savedCount}
          />
        )
      }
    >
      {loadingShelf && showLoading && (
        <LoadingPlaceholder kind="collection" blue={shelf === 'saved'} stack={stack}>
          Loading your Library…
        </LoadingPlaceholder>
      )}
      {!loadingShelf && (
        <CollectionStackContext value={stack}>
          <div
            className="library-collections loading-reveal"
            data-stack={stack || undefined}
            data-loading-slot={!browsingSet && library.isPending ? 'saved-reviewers' : undefined}
          >
            {!saved && (
              <MyDecks
                decks={decks}
                fillsScreen={nothingFollowsDecks || showCollections}
                onManage={() => setManagingMyDecks(true)}
              />
            )}
            {saved && (library.data || browsingSet || library.isError) && (
              <>
                <SavedSets
                  sets={library.data?.items}
                  linkedSet={linkedSet}
                  showLoading={showLoading}
                  detailFeedback={
                    browsingSet && (
                      <SavedSetLoadFeedback
                        selectedSet={linkedSet.selected}
                        unavailable={linkedSet.unavailable}
                        showNotice={showLinkedSetNotice}
                      />
                    )
                  }
                  loading={library.isPlaceholderData}
                  group={group}
                  counts={counts}
                  username={profile.username}
                  paginated={Boolean(after || nextCursor)}
                  readNeedsCheck={library.isError || library.isPaused}
                  onManage={() => setManagingSaved(true)}
                  onRemoved={showRemoval}
                />
                {!browsingSet && !library.isPlaceholderData && !library.isError && (
                  <LibraryPaging
                    after={after}
                    nextCursor={nextCursor}
                    previousPage={previousPage}
                    nextPage={nextPage}
                  />
                )}
              </>
            )}
            {!browsingSet && (
              <LibraryLoadFeedback
                library={library}
                showLoading={showLoading}
                onPrevious={after === undefined ? undefined : previousPage}
              />
            )}
          </div>
        </CollectionStackContext>
      )}
    </WorkspacePage>
  );
}

function isLoadingLibraryShelf(
  shelf: string | null,
  saved: boolean,
  defaultToSaved: boolean,
  decks: ReturnType<typeof useDecks>,
  library: ReturnType<typeof useSavedSets>,
) {
  const savedCountChoosesShelf = shelf === null && defaultToSaved;
  const waitingForSaved = !library.isFetched && library.data === undefined;
  if (waitingForSaved && (shelf === 'saved' || savedCountChoosesShelf)) return true;
  return !saved && !decks.isFetched && decks.data === undefined;
}

function SavedSetLoadFeedback({
  selectedSet,
  unavailable,
  showNotice,
}: Readonly<{
  selectedSet: ReturnType<typeof useSavedSet>;
  unavailable: boolean;
  showNotice: boolean;
}>) {
  if (unavailable)
    return (
      <p role="alert">
        <InlineWarning>This reviewer is no longer in your Library.</InlineWarning>
      </p>
    );
  if (showNotice)
    return (
      <LoadingPlaceholder kind="rows" blue>
        Loading the saved reviewer…
      </LoadingPlaceholder>
    );
  if (!selectedSet.isError) return null;
  return (
    <>
      <p role="alert" className="mb-4">
        <InlineWarning>This saved reviewer couldn’t load. Check your connection and try again.</InlineWarning>
      </p>
      <button
        type="button"
        className={secondaryButton}
        onClick={() => void selectedSet.refetch()}
        disabled={selectedSet.isFetching}
      >
        {selectedSet.isFetching ? 'Retrying…' : 'Retry saved reviewer'}
      </button>
    </>
  );
}

function LibraryPaging({
  after,
  nextCursor,
  previousPage,
  nextPage,
}: Readonly<{
  after?: string;
  nextCursor?: string | null;
  previousPage: () => void;
  nextPage: (cursor: string) => void;
}>) {
  if (after === undefined && !nextCursor) return null;
  return (
    <PageControls
      label="Library pages"
      onPrevious={after === undefined ? undefined : previousPage}
      onNext={nextCursor ? () => nextPage(nextCursor) : undefined}
    />
  );
}

function showLibraryCollections(shelf: string | null, firstPage: boolean, fetched: boolean, savedCount?: number) {
  return !firstPage || (savedCount === undefined ? fetched && shelf === 'saved' : savedCount > 0);
}

function isSavedShelf(shelf: string | null, firstPage: boolean, showCollections: boolean, defaultToSaved: boolean) {
  if (!firstPage) return true;
  if (!showCollections) return false;
  return shelf ? shelf === 'saved' : defaultToSaved;
}

type CollectionControlsProps = {
  saved: boolean;
  onShelfChange: (shelf: string) => void;
  savedButton: RefObject<HTMLButtonElement | null>;
  deckCount?: number;
  savedCount?: number;
};

function CollectionControls({
  saved,
  onShelfChange,
  savedButton,
  deckCount,
  savedCount,
}: Readonly<CollectionControlsProps>) {
  return (
    <div className="mb-3 @min-[64rem]/workspace:border-b @min-[64rem]/workspace:border-line">
      <fieldset className="collection-switch">
        <legend className="sr-only">Library collections</legend>
        <SegmentedChoice className="pressable" selected={!saved} onClick={() => onShelfChange('mine')}>
          <span>My decks</span>
          {deckCount !== undefined && <span className="collection-count">{deckCount}</span>}
        </SegmentedChoice>
        <SegmentedChoice
          ref={savedButton}
          className="pressable"
          data-saved=""
          selected={saved}
          onClick={() => onShelfChange('saved')}
        >
          <span>Saved</span>
          {savedCount !== undefined && <span className="collection-count">{savedCount}</span>}
        </SegmentedChoice>
      </fieldset>
    </div>
  );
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

function LibraryLoadFeedback({
  library,
  showLoading,
  onPrevious,
}: Readonly<{ library: ReturnType<typeof useSavedSets>; showLoading: boolean; onPrevious?: () => void }>) {
  return (
    <>
      {library.isPending && showLoading && <LoadingStatus>Loading saved reviewers…</LoadingStatus>}
      {library.isError && (
        <InlineRetryPanel
          className={library.data ? 'mt-4' : undefined}
          message={
            library.data
              ? 'Your saved reviewers couldn’t refresh. Check your connection and try again.'
              : 'Your saved reviewers couldn’t load. Check your connection and try again.'
          }
          onRetry={() => void library.refetch()}
          retryLabel={library.isFetching ? 'Retrying…' : 'Retry saved reviewers'}
          disabled={library.isFetching}
        >
          {onPrevious && (
            <button type="button" className={secondaryButton} onClick={onPrevious}>
              Previous
            </button>
          )}
        </InlineRetryPanel>
      )}
    </>
  );
}
