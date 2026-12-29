import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { useDueCounts } from '../../../shared/product/dueCounts';
import './collection-layout.css';
import { SegmentedChoice, segmentedControl, segmentedOption } from '../../../shared/ui/SegmentedChoice';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { useOutletContext, useSearchParams } from 'react-router';
import { useRef, useState, type RefObject } from 'react';
import type { Deck } from '../application/decks';
import type { LibraryPage as SavedPage, ReviewCounts } from '../application/library';
import type { useSavedSets } from './useSavedSets';
import type { LibraryRouteData } from './LibraryRoute';
import type { LibraryBrowsing } from './LibraryBrowsingLayout';
import { CreateDeckLink, MyDecks } from './MyDecks';
import type { useDecks } from './useDecks';
import { SavedSets } from './SavedSets';
import { PageControls } from '../../../shared/ui/PageControls';
import { usePageCursor } from '../../../shared/navigation/usePageCursor';
import { secondaryButton } from '../../../shared/ui/buttonStyles';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { LoadingPlaceholder, LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { useNavigationRail } from '../../../shared/ui/useNavigationRail';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { LibraryActionsMenu } from './LibraryActionsMenu';
import { SavedSetLoadFeedback } from './SavedReviewerContent';
import { LibrarySearchRow } from './LibrarySearchRow';

export function LibraryPage({
  data,
  showLoading,
  removed,
  onRemoved,
}: Readonly<{
  data: LibraryRouteData;
  showLoading: boolean;
  removed: boolean;
  onRemoved: (title: string, restoreFocus: boolean) => void;
}>) {
  const profile = useOutletContext<LibraryBrowsing>();
  const dueCounts = useDueCounts();
  const hasRail = useNavigationRail();
  const [focusHeading] = useState(() => !removed);
  const { cursor: after, previousPage, nextPage } = usePageCursor();
  const [params, setParams] = useSearchParams();
  const { group, browsingSet, library, decks, linkedSet } = data;
  const firstPage = after === undefined;
  const shelf = params.get('shelf');
  const savedShelfButton = useRef<HTMLButtonElement>(null);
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
  const { startSelecting: openSelection, ...pageSelection } = usePageSelection(browsingSet, saved);
  const showCreate = !saved && Boolean(deckCount);
  const loadingShelf =
    !browsingSet &&
    firstPage &&
    !removed &&
    (!dueCounts.settled || isLoadingLibraryShelf(shelf, saved, defaultToSaved, decks, library));
  const showSavedSets = saved && Boolean(library.data || browsingSet || library.isError);
  const showLinkedSetNotice = showLoading && linkedSet.loadingDetail;
  const pageTurns = !browsingSet && libraryPageTurns(library, after, previousPage, nextPage);

  function startSelecting() {
    if (saved) setManagingSaved(true);
    else setManagingMyDecks(true);
    openSelection();
  }

  function chooseShelf(value: string) {
    if (value !== 'saved') setManagingSaved(false);
    const next = new URLSearchParams();
    next.set('shelf', value);
    if (group === 'paused') next.set('setStatus', group);
    setParams(next, { replace: true });
  }
  return (
    <WorkspacePage
      title={browsingSet ? undefined : 'Library'}
      focusHeading={focusHeading}
      className="library-page"
      pinnedHeader={!browsingSet}
      headingAction={
        !browsingSet && (
          <div className="library-title-actions flex min-w-0 flex-wrap items-center justify-end gap-3">
            <LibraryActionsMenu
              trigger={pageSelection.trigger}
              {...(loadingShelf ? undefined : shelfMenu(saved, decks.data, library.data, startSelecting))}
            />
            {showCreate && <CreateDeckLink />}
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
      {!browsingSet && (loadingShelf || (saved && !showSavedSets)) && <LibrarySearchRow />}
      {loadingShelf && showLoading && (
        <LibraryPlaceholder blue={shelf === 'saved'} besideShelves={hasRail && showCollections} />
      )}
      {!loadingShelf && (
        <div
          className="library-collections loading-reveal"
          data-loading-slot={!browsingSet && library.isPending ? 'saved-reviewers' : undefined}
        >
          {!saved && (
            <MyDecks
              decks={decks}
              fillsScreen={nothingFollowsDecks || showCollections}
              onManage={() => setManagingMyDecks(true)}
              selection={pageSelection}
            />
          )}
          {showSavedSets && (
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
                pager={pageTurns && !hasRail && <PageControls label="Library pages" {...pageTurns} />}
                readNeedsCheck={library.isError || library.isPaused}
                onManage={() => setManagingSaved(true)}
                selection={pageSelection}
                onRemoved={onRemoved}
              />
              {pageTurns && (
                <div className="mt-5 hidden justify-end @min-[40rem]/workspace:flex">
                  <PageControls label="Pages below the list" {...pageTurns} />
                </div>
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
      )}
    </WorkspacePage>
  );
}

function usePageSelection(browsingSet: boolean, saved: boolean) {
  const trigger = useRef<HTMLButtonElement>(null);
  const shownShelf = saved ? 'saved' : 'mine';
  const [selectingShelf, setSelectingShelf] = useState<typeof shownShelf | null>(null);
  const leftShelf = browsingSet || selectingShelf !== shownShelf;
  if (selectingShelf && leftShelf) setSelectingShelf(null);
  return {
    open: selectingShelf !== null && !leftShelf,
    trigger,
    startSelecting: () => setSelectingShelf(shownShelf),
    onClose: () => setSelectingShelf(null),
  };
}

function shelfMenu(
  saved: boolean,
  decks: readonly Deck[] | undefined,
  library: SavedPage | undefined,
  onSelect: () => void,
) {
  if (saved) {
    if (!library?.items.length) return undefined;
    return {
      summary: library.counts && shelfSummary(library.counts, 'reviewer'),
      selection: { label: 'Select reviewers', hint: 'Pause or remove several', onSelect },
    };
  }
  if (!decks?.length) return undefined;
  const paused = decks.filter(({ archived }) => archived).length;
  return {
    summary: shelfSummary({ active: decks.length - paused, paused }, 'deck'),
    selection: { label: 'Select decks', hint: 'Pause or delete several', onSelect },
  };
}

function shelfSummary({ active, paused }: ReviewCounts, noun: string) {
  const nouns = (count: number) => (count === 1 ? noun : `${noun}s`);
  if (paused === 0) return `${active} ${nouns(active)}`;
  return `${active} active ${nouns(active)} · ${paused} paused`;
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

function libraryPageTurns(
  library: ReturnType<typeof useSavedSets>,
  after: string | undefined,
  previousPage: () => void,
  nextPage: (cursor: string) => void,
) {
  const nextCursor = library.data?.nextCursor;
  if (library.isError || (after === undefined && !nextCursor)) return undefined;
  if (library.isPlaceholderData) return {};
  return {
    onPrevious: after === undefined ? undefined : previousPage,
    onNext: nextCursor ? () => nextPage(nextCursor) : undefined,
  };
}

function showLibraryCollections(shelf: string | null, firstPage: boolean, fetched: boolean, savedCount?: number) {
  return !firstPage || (savedCount === undefined ? fetched && shelf === 'saved' : savedCount > 0);
}

function isSavedShelf(shelf: string | null, firstPage: boolean, showCollections: boolean, defaultToSaved: boolean) {
  if (!firstPage) return true;
  if (!showCollections) return false;
  return shelf ? shelf === 'saved' : defaultToSaved;
}

const shelfChoice = `pressable flex-wrap ${segmentedOption}`;

function LibraryPlaceholder({ blue, besideShelves }: Readonly<{ blue: boolean; besideShelves: boolean }>) {
  return (
    <LoadingPlaceholder kind="collection" blue={blue} showField={!besideShelves}>
      Loading your Library…
    </LoadingPlaceholder>
  );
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
  const frame = useRef<HTMLFieldSetElement>(null);
  useActionFrame(frame);
  return (
    <div className="library-shelves mb-3">
      <fieldset
        ref={frame}
        className={`${segmentedControl} library-switch library-shelf-switch grid grid-cols-[repeat(auto-fit,minmax(min(100%,7rem),1fr))]`}
      >
        <legend className="sr-only">Library collections</legend>
        <SegmentedChoice className={shelfChoice} selected={!saved} onClick={() => onShelfChange('mine')}>
          <span>My decks</span>
          {deckCount !== undefined && <span className="collection-count">{deckCount}</span>}
        </SegmentedChoice>
        <SegmentedChoice
          ref={savedButton}
          className={shelfChoice}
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

function LibraryLoadFeedback({
  library,
  showLoading,
  onPrevious,
}: Readonly<{ library: ReturnType<typeof useSavedSets>; showLoading: boolean; onPrevious?: () => void }>) {
  const previousPage = onPrevious && (
    <button type="button" className={secondaryButton} onClick={onPrevious}>
      Previous
    </button>
  );
  return (
    <>
      {library.isPending && showLoading && <LoadingStatus>Loading saved reviewers…</LoadingStatus>}
      {library.isError && library.data && (
        <InlineRetryPanel
          className="mt-4"
          message="Your saved reviewers couldn’t refresh. Check your connection and try again."
          onRetry={() => void library.refetch()}
          retryLabel={library.isFetching ? 'Retrying…' : 'Retry saved reviewers'}
          disabled={library.isFetching}
          secondaryAction={previousPage}
        />
      )}
      {library.isError && !library.data && (
        <LoadProblemCard
          title="Your saved reviewers couldn’t load"
          onRetry={() => void library.refetch()}
          retrying={library.isFetching}
          retryLabel="Retry saved reviewers"
          secondaryAction={previousPage}
        />
      )}
    </>
  );
}
