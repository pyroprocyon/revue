import { MessageCard } from '../../../shared/ui/MessageCard';
import { BookOpen, CirclePause } from 'lucide-react';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useDueCounts } from '../../../shared/product/dueCounts';
import { reviewersMostDueFirst } from './collectionOrder';
import { useLocation, useSearchParams } from 'react-router';
import type { ReviewCounts, ReviewGroup, SavedSet } from '../application/library';
import { DeckCarousel } from './DeckCarousel';
import { CollectionGrid } from './CollectionGrid';
import { CollectionMoreButton } from './CollectionMoreButton';
import { CollectionSearch } from './CollectionSearch';
import { CollectionStatusMenu } from './CollectionStatusMenu';
import type { PageSelection } from './LibraryActionsMenu';
import { LibrarySearchRow } from './LibrarySearchRow';
import { useListNotice } from './useListNotice';
import { SearchWithControls } from './SearchWithControls';
import { LIBRARY_PATH, savedSetListParams } from '../../../shared/navigation/paths';
import { FocusRequestContext, usePageHeadingFocus } from '../../../shared/ui/FocusRequestContext';
import { SearchResultStatus, noMatchesText } from '../../../shared/ui/SearchResultStatus';
import { accentSecondaryButton } from '../../../shared/ui/buttonStyles';
import { routeState } from '../../../shared/navigation/routeState';
import type { LibraryRouteData } from './LibraryRoute';
import { useNavigationRail } from '../../../shared/ui/useNavigationRail';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { SavedSetDetails } from './SavedReviewerContent';
import { DeferredSavedReviewerActions } from './DeferredSavedReviewerActions';
import { useActionLongPress } from './useActionLongPress';
import { useUrlSearch } from './useUrlSearch';
import type { CollectionLinkItem } from './collectionItem';

type Props = Readonly<{
  sets?: SavedSet[];
  linkedSet: LibraryRouteData['linkedSet'];
  detailFeedback?: ReactNode;
  showLoading: boolean;
  loading: boolean;
  group: ReviewGroup;
  counts?: ReviewCounts;
  username: string;
  paginated: boolean;
  pager?: ReactNode;
  readNeedsCheck: boolean;
  onManage: () => void;
  selection: PageSelection;
  onRemoved: (title: string, focus: boolean) => void;
}>;

export function SavedSets({
  sets,
  linkedSet,
  detailFeedback,
  showLoading,
  loading,
  group,
  counts,
  username,
  paginated,
  pager,
  readNeedsCheck,
  onManage,
  selection,
  onRemoved,
}: Props) {
  const [params, setParams] = useSearchParams();
  const { detail } = linkedSet;
  const location = useLocation();
  const requestFocus = useContext(FocusRequestContext);
  const focusPageHeading = usePageHeadingFocus();
  const returnedReviewerId = routeState(location).returnedReviewerId ?? null;
  const previousDetail = useRef(returnedReviewerId);
  const [opened, setOpened] = useState(params.get('set') ?? returnedReviewerId);
  const hasRail = useNavigationRail();
  const list = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const actionsTrigger = useRef<HTMLElement | null>(null);
  const [action, setAction] = useState<{ reviewer: SavedSet; view: string } | null>(null);
  const [notice, setNotice] = useListNotice(selection.open);
  useToastFeedback('info', notice || null);
  const urlTerm = params.get('q') ?? '';
  const writeQuery = useCallback(
    (value: string) => {
      const next = new URLSearchParams(params);
      next.set('shelf', 'saved');
      if (value) next.set('q', value);
      else next.delete('q');
      setParams(next, {
        replace: true,
        state: { ...routeState(location), fromSavedSetList: false, savedCardCursors: undefined },
      });
    },
    [location, params, setParams],
  );
  const reviewerSearch = useUrlSearch({
    scope: `${group}:${params.get('set') ?? ''}`,
    urlTerm,
    filtersInBrowser: true,
    writeUrl: writeQuery,
  });
  const { term } = reviewerSearch;
  const shownParams = new URLSearchParams(params);
  if (term) shownParams.set('q', term);
  else shownParams.delete('q');
  const view = `${group}:${params.get('after') ?? ''}:${term}`;
  const { counts: dueCounts } = useDueCounts();
  const groupSets = useMemo(
    () =>
      reviewersMostDueFirst(
        (sets ?? []).filter((set) => Boolean(set.reviewsPaused) === (group === 'paused')),
        dueCounts,
      ),
    [sets, group, dueCounts],
  );
  const matches = loading ? [] : groupSets.filter((set) => set.title.toLowerCase().includes(term.trim().toLowerCase()));
  const showStatus = group === 'paused' || !counts || counts.paused > 0;
  const showing = detail?.id ?? null;
  const longPress = useActionLongPress(openActions);
  useEffect(() => {
    const previous = previousDetail.current;
    previousDetail.current = showing;
    if (previous && !showing) {
      const frame = requestAnimationFrame(() => {
        const links = list.current?.querySelectorAll<HTMLAnchorElement>('[data-library-deck]') ?? [];
        const anchor = Array.from(links).find(
          (link) => link.dataset.libraryDeck === previous && link.getClientRects().length > 0,
        );
        requestFocus(anchor ?? list.current?.querySelector<HTMLButtonElement>('[data-collection-status]') ?? null);
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [showing, requestFocus]);

  function openSet(id: string) {
    const next = savedSetListParams(shownParams);
    next.set('shelf', 'saved');
    next.set('set', id);
    setParams(next, { state: { ...routeState(location), fromSavedSetList: true, savedCardCursors: undefined } });
  }
  function onOpen(event: MouseEvent<HTMLAnchorElement>) {
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.altKey ||
      event.shiftKey
    )
      return;
    const id = event.currentTarget.dataset.libraryDeck;
    if (!id) return;
    event.preventDefault();
    setOpened(id);
    openSet(id);
  }
  function openActions(id: string, trigger: HTMLElement) {
    const reviewer = matches.find((item) => item.id === id);
    if (!reviewer) return;
    actionsTrigger.current = trigger;
    setNotice('');
    setAction({ reviewer, view });
    onManage();
  }

  const menuReviewer = action?.view === view ? action.reviewer : null;

  function closeActions() {
    const trigger = selection.open ? selection.trigger.current : actionsTrigger.current;
    setAction(null);
    selection.onClose();
    requestAnimationFrame(() => {
      const status = list.current?.querySelector<HTMLElement>('[data-collection-status]');
      const searchOpener = list.current?.querySelector<HTMLElement>('.search-with-controls-open');
      const search = [searchInput.current, searchOpener].find((control) => control?.getClientRects().length);
      requestFocus(
        trigger?.getClientRects().length ? trigger : (search ?? status ?? document.querySelector('.library-page h1')),
      );
    });
  }

  function actionButton(item: CollectionLinkItem) {
    return <CollectionMoreButton title={item.title} onOpen={(button) => openActions(item.id, button)} />;
  }

  function chooseGroup(option: ReviewGroup) {
    if (option === group) return;
    const next = new URLSearchParams(shownParams);
    next.set('shelf', 'saved');
    next.delete('after');
    if (option === 'active') next.delete('setStatus');
    else next.set('setStatus', option);
    setOpened(null);
    setParams(next, { replace: true });
  }
  function showOtherGroup() {
    chooseGroup(otherGroupOf(group));
    focusPageHeading();
  }

  const items = matches.map((set) => {
    const next = savedSetListParams(shownParams);
    next.set('shelf', 'saved');
    next.set('set', set.id);
    return { ...set, archived: set.reviewsPaused, savedSetPath: `${LIBRARY_PATH}?${next}` };
  });
  const searchLabel = paginated ? 'Search reviewers on this page' : 'Search reviewers';
  const search = (Boolean(sets?.length) || term || paginated || showStatus) && (
    <CollectionSearch
      label={searchLabel}
      clearLabel="Clear reviewer search"
      value={term}
      onChange={reviewerSearch.onSearch}
      onClear={reviewerSearch.onClearSearch}
      inputRef={searchInput}
    />
  );
  const emptyShelf = { group, paginated, counts, onShow: showOtherGroup };
  const emptyResults = term ? (
    <NoMatchingReviewers {...emptyShelf} term={term} onClear={reviewerSearch.onClearSearch} />
  ) : (
    <output className="block">
      <EmptyShelf {...emptyShelf} />
    </output>
  );
  const results = items.length ? (
    <>
      <DeckCarousel
        decks={items}
        fillsScreen
        restartKey={view}
        startIndex={Math.max(
          0,
          items.findIndex((set) => set.id === opened),
        )}
        onOpen={onOpen}
        deckActions={actionButton}
      />
      <CollectionGrid decks={items} onOpen={onOpen} deckActions={actionButton} />
    </>
  ) : (
    emptyResults
  );
  if (detail) {
    return (
      <SavedSetDetails
        set={detail}
        linkedSet={linkedSet}
        showLoading={showLoading}
        username={username}
        backTo={`${LIBRARY_PATH}?${savedSetListParams(params)}`}
        onRemoved={onRemoved}
      />
    );
  }
  return (
    <section aria-labelledby="saved-sets-heading">
      <h2 id="saved-sets-heading" className="sr-only">
        Saved reviewers
      </h2>
      {detailFeedback || (
        <div ref={list} className="deck-action-targets saved-reviewer-actions" {...longPress}>
          <LibrarySearchRow>
            {search && (
              <SearchWithControls
                search={search}
                controls={
                  <>
                    {showStatus && (
                      <CollectionStatusMenu
                        saved
                        group={group}
                        counts={counts}
                        menuAlign={pager ? 'start' : 'end'}
                        onChoose={chooseGroup}
                      />
                    )}
                    {pager}
                  </>
                }
                controlsFirst={hasRail}
                searchLabel={searchLabel}
                expandable={Boolean(pager)}
                term={term}
                inputRef={searchInput}
                onCancel={reviewerSearch.onClearSearch}
              />
            )}
          </LibrarySearchRow>
          {loading ? (
            <WhenSlow>
              <LoadingStatus className="mt-3">Loading saved reviewers…</LoadingStatus>
            </WhenSlow>
          ) : (
            sets && results
          )}
        </div>
      )}
      {(selection.open || menuReviewer) && !detailFeedback && (
        <DeferredSavedReviewerActions
          reviewer={menuReviewer}
          choices={matches}
          matching={Boolean(term.trim())}
          paginated={paginated}
          username={username}
          readNeedsCheck={readNeedsCheck || loading}
          onClose={closeActions}
          onChanged={setNotice}
        />
      )}
    </section>
  );
}

type EmptyShelfProps = Readonly<{
  group: ReviewGroup;
  paginated: boolean;
  counts: ReviewCounts | undefined;
  onShow: () => void;
}>;

const otherGroupOf = (group: ReviewGroup): ReviewGroup => (group === 'active' ? 'paused' : 'active');

function NoMatchingReviewers({
  group,
  paginated,
  counts,
  term,
  onShow,
  onClear,
}: EmptyShelfProps & Readonly<{ term: string; onClear: () => void }>) {
  const otherGroupHasReviewers = Boolean(counts?.[otherGroupOf(group)]);
  const searched = otherGroupHasReviewers ? `${group} saved reviewers` : 'saved reviewers';
  return (
    <SearchResultStatus
      onClear={onClear}
      otherAction={otherGroupHasReviewers && <ShowOtherGroup group={group} onShow={onShow} />}
    >
      {noMatchesText(paginated ? `${searched} on this page` : searched, term)}
    </SearchResultStatus>
  );
}

function ShowOtherGroup({ group, onShow }: Pick<EmptyShelfProps, 'group' | 'onShow'>) {
  return (
    <button type="button" className={accentSecondaryButton} onClick={onShow}>
      Show {otherGroupOf(group)} reviewers
    </button>
  );
}

function EmptyShelf({ group, paginated, counts, onShow }: EmptyShelfProps) {
  if (paginated) {
    return (
      <MessageCard icon={BookOpen} heading="p" title="No more saved reviewers">
        Go back to the previous page.
      </MessageCard>
    );
  }
  const showsActive = group === 'active';
  return (
    <MessageCard
      icon={showsActive ? CirclePause : BookOpen}
      heading="p"
      title={showsActive ? 'No active reviewers' : 'No paused reviewers'}
      actions={<ShowOtherGroup group={group} onShow={onShow} />}
    >
      {showsActive ? pausedReviewersText(counts?.paused) : 'All your saved reviewers are active.'}
    </MessageCard>
  );
}

function pausedReviewersText(paused: number | undefined) {
  if (paused === undefined) return 'Your saved reviewers are paused. Resume one to review it again.';
  if (paused === 1) return 'Your saved reviewer is paused. Resume it to review it again.';
  return `Your ${paused} saved reviewers are paused. Resume one to review it again.`;
}
