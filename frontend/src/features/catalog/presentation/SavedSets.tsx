import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useContext, useEffect, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import type { ReviewCounts, ReviewGroup, SavedSet } from '../application/library';
import { DeckCarousel } from './DeckCarousel';
import { CollectionGrid } from './CollectionGrid';
import { CollectionMoreButton } from './CollectionMoreButton';
import { CollectionSearch } from './CollectionSearch';
import { CollectionStatusMenu } from './CollectionStatusMenu';
import { LIBRARY_PATH, savedSetListParams } from '../../../shared/navigation/paths';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { SearchResultStatus } from '../../../shared/ui/SearchResultStatus';
import { routeState } from '../../../shared/navigation/routeState';
import type { LibraryRouteData } from './LibraryRoute';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { LoadingPlaceholder, LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { DeferredSavedReviewerActions } from './DeferredSavedReviewerActions';
import { useActionLongPress } from './useActionLongPress';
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
  readNeedsCheck: boolean;
  onManage: () => void;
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
  readNeedsCheck,
  onManage,
  onRemoved,
}: Props) {
  const [params, setParams] = useSearchParams();
  const { detail } = linkedSet;
  const location = useLocation();
  const requestFocus = useContext(FocusRequestContext);
  const previousDetail = useRef<string | null>(null);
  const [opened, setOpened] = useState<string | null>(params.get('set'));
  const list = useRef<HTMLDivElement>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const actionsTrigger = useRef<HTMLElement | null>(null);
  const [action, setAction] = useState<{ reviewer: SavedSet; view: string } | null>(null);
  const [notice, setNotice] = useState('');
  useToastFeedback('info', notice || null);
  const term = params.get('q') ?? '';
  const view = `${group}:${params.get('after') ?? ''}:${term}`;
  const groupSets = (sets ?? []).filter((set) => Boolean(set.reviewsPaused) === (group === 'paused'));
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

  function setParam(key: string, value: string) {
    const next = key === 'set' ? savedSetListParams(params) : new URLSearchParams(params);
    next.set('shelf', 'saved');
    if (value) next.set(key, value);
    else next.delete(key);
    const opening = key === 'set' && Boolean(value);
    setParams(next, {
      replace: !opening,
      state: { ...routeState(location), fromSavedSetList: opening, savedCardCursors: undefined },
    });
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
    setParam('set', id);
  }
  function openActions(id: string, trigger: HTMLElement) {
    const reviewer = matches.find((item) => item.id === id);
    if (!reviewer) return;
    actionsTrigger.current = trigger;
    setNotice('');
    setAction({ reviewer, view });
    onManage();
  }

  function closeActions() {
    setAction(null);
    requestAnimationFrame(() => {
      const trigger = actionsTrigger.current;
      const status = list.current?.querySelector<HTMLElement>('[data-collection-status]');
      requestFocus(
        trigger?.getClientRects().length
          ? trigger
          : (searchInput.current ?? status ?? document.querySelector('.library-page h1')),
      );
    });
  }

  function actionButton(item: CollectionLinkItem) {
    return <CollectionMoreButton title={item.title} onOpen={(button) => openActions(item.id, button)} />;
  }

  function chooseGroup(option: ReviewGroup) {
    if (option === group) return;
    const next = new URLSearchParams(params);
    next.set('shelf', 'saved');
    next.delete('after');
    if (option === 'active') next.delete('setStatus');
    else next.set('setStatus', option);
    setOpened(null);
    setParams(next, { replace: true });
  }
  const items = matches.map((set) => {
    const next = savedSetListParams(params);
    next.set('shelf', 'saved');
    next.set('set', set.id);
    return { ...set, archived: set.reviewsPaused, savedSetPath: `${LIBRARY_PATH}?${next}` };
  });
  const searchLabel = paginated ? 'Search reviewers on this page' : 'Search reviewers';
  const search = ((sets?.length ?? 0) > 1 || term || paginated || showStatus) && (
    <CollectionSearch
      label={searchLabel}
      placeholder={searchLabel}
      clearLabel="Clear reviewer search"
      value={term}
      onChange={(value) => setParam('q', value)}
      inputRef={searchInput}
    />
  );
  const emptyResults = term ? (
    <SearchResultStatus>No saved reviewers match your search.</SearchResultStatus>
  ) : (
    <output>{emptyShelfMessage(group, paginated)}</output>
  );
  const results = items.length ? (
    <>
      <DeckCarousel
        key={`${group}:${params.get('after') ?? ''}:${term}`}
        decks={items}
        fillsScreen={!paginated}
        initialIndex={Math.max(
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
          {showStatus ? (
            <CollectionStatusMenu saved group={group} counts={counts} onChoose={chooseGroup}>
              {search}
            </CollectionStatusMenu>
          ) : (
            search
          )}
          {loading ? (
            <WhenSlow>
              <LoadingStatus className="mt-3">Loading saved reviewers…</LoadingStatus>
            </WhenSlow>
          ) : (
            sets && results
          )}
        </div>
      )}
      {action?.view === view && !detailFeedback && (
        <DeferredSavedReviewerActions
          reviewer={action.reviewer}
          choices={matches}
          username={username}
          readNeedsCheck={readNeedsCheck || loading}
          onClose={closeActions}
          onChanged={setNotice}
        />
      )}
    </section>
  );
}

function SavedSetDetails({
  set,
  linkedSet: { browser, cards },
  showLoading,
  username,
  backTo,
  onRemoved,
}: Readonly<{
  set: SavedSet;
  linkedSet: Props['linkedSet'];
  showLoading: boolean;
  username: string;
  backTo: string;
  onRemoved: Props['onRemoved'];
}>) {
  if (!browser) {
    return showLoading ? (
      <LoadingPlaceholder kind="rows" blue>
        Loading the saved reviewer…
      </LoadingPlaceholder>
    ) : null;
  }
  if ('error' in browser) throw browser.error;
  const SavedSetBrowser = browser.component;
  return (
    <SavedSetBrowser
      key={`${username}:${set.id}`}
      set={set}
      cards={cards}
      showLoading={showLoading}
      username={username}
      backTo={backTo}
      onRemoved={onRemoved}
    />
  );
}

function emptyShelfMessage(group: ReviewGroup, paginated: boolean) {
  if (paginated) return 'No more saved reviewers.';
  return `No ${group} saved reviewers.`;
}
