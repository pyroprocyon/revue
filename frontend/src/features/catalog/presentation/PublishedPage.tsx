import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link, useLocation, useNavigationType, useOutletContext, useSearchParams } from 'react-router';
import { PUBLISHED_PATH, setPath } from '../../../shared/navigation/paths';
import { OPENED_FROM_PUBLISHED } from '../../../shared/navigation/routeState';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { SearchResultStatus } from '../../../shared/ui/SearchResultStatus';
import { FocusRequestContext, InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { CollectionIcon } from '../../../shared/ui/CollectionIcon';
import { LoadingPlaceholder, LoadMoreStatus } from '../../../shared/ui/LoadingFeedback';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { CollectionSearch } from './CollectionSearch';
import { CollectionTiles } from './CollectionGrid';
import { CollectionLayoutSwitch } from './CollectionLayoutSwitch';
import type { CollectionLinkItem } from './collectionItem';
import { CollectionStackContext } from './useCollectionLayoutVisible';
import { CollectionCarousel } from './DeckCarousel';
import { ReviewerSubjectIcon } from './ReviewerSubjectIcon';
import { usePublicContentQueries } from './PublicContentProvider';
import { useSavedReviewerKeys } from './useSavedSets';
import { SERVER_SEARCH_DELAY_MS, useUrlSearch } from './useUrlSearch';
import type { PublicSetPage } from '../application/publicContent';

const REVIEWERS_HEADING_ID = 'reviewers-heading';
const positionKey = ['published-position'] as const;

type CatalogPosition = { locationKey: string; scrollY: number; setKey: string; pageCount: number };

export function PublishedPage() {
  const { publishedSubjectsQuery } = usePublicContentQueries();
  const catalog = useQuery(publishedSubjectsQuery);
  const queryClient = useQueryClient();
  const location = useLocation();
  const navigationType = useNavigationType();
  const interactionsPaused = useContext(InteractionPausedContext);
  const requestFocus = useContext(FocusRequestContext);
  const [params, setParams] = useSearchParams();
  const requestedSubject = params.get('subject') || undefined;
  const { typing, ...search } = useBrowseSearch(requestedSubject ?? '');
  const searchTerm = search.term.trim();
  const term = searchTerm.toLocaleLowerCase();
  const stack = params.get('view') === 'stack';
  const [lastOpenedSubject, setLastOpenedSubject] = useState(requestedSubject);
  const restoredTopic = useRef<{ position: CatalogPosition; link: HTMLAnchorElement } | null>(null);
  const searchInput = useRef<HTMLInputElement>(null);
  const catalogPosition = queryClient.getQueryData<CatalogPosition>(positionKey);
  const returning = navigationType === 'POP' && catalogPosition?.locationKey === location.key;
  const hasCatalog = catalog.data !== undefined;

  const subjects = useMemo(
    () => [...(catalog.data ?? [])].sort((left, right) => left.subject.localeCompare(right.subject)),
    [catalog.data],
  );
  const selected = subjects.find(({ subject }) => subject === requestedSubject);
  const matches = subjects.filter(({ subject }) => subject.toLocaleLowerCase().includes(term));
  const showSubjects = !selected && matches.length > 0;
  const restoreSubject = showSubjects && Boolean(lastOpenedSubject) && navigationType !== 'REPLACE' && !typing;
  const subjectFocusId = restoreSubject ? lastOpenedSubject : undefined;
  const subjectInView = selected?.subject;
  const subjectHeading = catalog.isPending ? requestedSubject : subjectInView;
  const subjectForAccent = hasCatalog ? subjectInView : requestedSubject;
  const topicSearch = useSubjectTopics(subjectForAccent, searchTerm);
  const { topics } = topicSearch;

  const restoreTopic = useCallback(
    (link: HTMLAnchorElement) => {
      if (!catalogPosition) return;
      const previous = restoredTopic.current;
      if (
        previous?.position === catalogPosition &&
        (previous.link.isConnected || document.activeElement !== document.body)
      ) {
        return;
      }
      restoredTopic.current = { position: catalogPosition, link };
      const top = link.dataset.libraryDeck === catalogPosition.setKey ? catalogPosition.scrollY : 0;
      window.scrollTo({ top, behavior: 'instant' });
      if (interactionsPaused) requestFocus(link);
      else link.focus({ preventScroll: true });
    },
    [catalogPosition, interactionsPaused, requestFocus],
  );

  useLayoutEffect(() => {
    if (subjectInView && !returning && !interactionsPaused && document.activeElement !== searchInput.current) {
      document.getElementById(REVIEWERS_HEADING_ID)?.focus({ preventScroll: true });
    }
  }, [subjectInView, interactionsPaused, returning]);

  function changeLayout(showStack: boolean) {
    if (stack === showStack) return;
    setParams(
      (current) => {
        if (showStack) current.set('view', 'stack');
        else current.delete('view');
        return current;
      },
      { replace: true },
    );
  }

  function rememberSubject(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    setLastOpenedSubject(event.currentTarget.dataset.libraryDeck ?? '');
  }

  function rememberTopic(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
    const setKey = event.currentTarget.dataset.libraryDeck;
    if (!setKey) return;
    queryClient.setQueryData<CatalogPosition>(positionKey, {
      locationKey: location.key,
      scrollY: window.scrollY,
      setKey,
      pageCount: topics.data?.pages.length ?? 1,
    });
  }

  const collectionParams = new URLSearchParams();
  const subjectSearch = params.get('subjectSearch');
  if (subjectSearch) collectionParams.set('q', subjectSearch);
  if (stack) collectionParams.set('view', 'stack');
  const collectionPath = collectionParams.size ? `${PUBLISHED_PATH}?${collectionParams}` : PUBLISHED_PATH;

  const items = matches.map(({ subject, topicCount }) => {
    const subjectParams = new URLSearchParams({ subject });
    if (search.term) subjectParams.set('subjectSearch', search.term);
    if (stack) subjectParams.set('view', 'stack');
    return {
      id: subject,
      title: subject,
      to: `${PUBLISHED_PATH}?${subjectParams}`,
      countLabel: `${topicCount} ${topicCount === 1 ? 'topic' : 'topics'}`,
      icon: <ReviewerSubjectIcon subject={subject} />,
      saved: true,
    };
  });
  const layoutCount = selected?.topicCount ?? (showSubjects ? subjects.length : 0);
  const searchTarget = subjectHeading ? 'topic' : 'subject';
  const searchLabel = `Search ${searchTarget}s`;
  const headerControls = (catalog.isPending || subjects.length > 0) && (
    <CollectionSearch
      label={searchLabel}
      placeholder={searchLabel}
      clearLabel={`Clear ${searchTarget} search`}
      value={search.term}
      onChange={search.onSearch}
      onClear={search.onClearSearch}
      inputRef={searchInput}
    />
  );

  return (
    <WorkspacePage
      title={subjectHeading ?? 'Reviewers'}
      className={subjectForAccent && 'reviewer-topics'}
      headingId={REVIEWERS_HEADING_ID}
      headingIcon={subjectHeading && <ReviewerSubjectIcon subject={subjectHeading} />}
      aboveTitle={
        subjectHeading && (
          <Link
            to={collectionPath}
            className="pressable header-link -ml-2"
            onClick={() => setLastOpenedSubject(subjectHeading)}
          >
            <ChevronLeft aria-hidden="true" />
            Reviewers
          </Link>
        )
      }
      focusHeading={!returning && !restoreSubject && navigationType !== 'REPLACE' && !typing}
      headingAction={layoutCount > 1 && <CollectionLayoutSwitch stack={stack} onChange={changeLayout} />}
      headerControls={headerControls}
    >
      {catalog.isPending && (
        <WhenSlow>
          <LoadingPlaceholder kind="collection" blue stack={stack} showField={false}>
            {requestedSubject ? 'Loading topics…' : 'Loading reviewers…'}
          </LoadingPlaceholder>
        </WhenSlow>
      )}
      {catalog.isError && !hasCatalog && (
        <InlineRetryPanel message="Reviewers couldn’t load." onRetry={() => void catalog.refetch()} />
      )}
      {hasCatalog && subjects.length === 0 && (
        <p className="screen-enter text-muted">
          No reviewers are available yet. Create a deck in Library to study your own cards.
        </p>
      )}
      {showSubjects && (
        <CollectionStackContext value={stack}>
          <div className="reviewer-collections loading-reveal" data-stack={stack || undefined}>
            <CollectionCarousel
              kind="subjects"
              fillsScreen
              items={items}
              restartKey={term}
              startIndex={
                restoreSubject
                  ? Math.max(
                      0,
                      matches.findIndex(({ subject }) => subject === lastOpenedSubject),
                    )
                  : 0
              }
              focusId={subjectFocusId}
              onOpen={rememberSubject}
            />
            <CollectionTiles items={items} kind="subjects" focusId={subjectFocusId} onOpen={rememberSubject} />
          </div>
        </CollectionStackContext>
      )}
      {selected && (
        <SubjectTopics
          key={selected.subject}
          topics={topics}
          search={topicSearch.search}
          searchPending={topicSearch.searchPending}
          stack={stack}
          returnTo={returning ? catalogPosition : undefined}
          onOpen={rememberTopic}
          onRestoreFocus={restoreTopic}
        />
      )}
      {!selected && subjects.length > 0 && matches.length === 0 && (
        <SearchResultStatus>No matching subjects.</SearchResultStatus>
      )}
    </WorkspacePage>
  );
}

function useBrowseSearch(scope: string) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const writeQuery = useCallback(
    (value: string) =>
      setParams(
        (current) => {
          if (value) current.set('q', value);
          else current.delete('q');
          return current;
        },
        { replace: true },
      ),
    [setParams],
  );
  const search = useUrlSearch({ scope, urlTerm: params.get('q') ?? '', filtersInBrowser: true, writeUrl: writeQuery });
  const [typedOn, setTypedOn] = useState<string>();
  if (typedOn !== undefined && typedOn !== location.key) setTypedOn(undefined);
  const { onSearch } = search;
  const typeSearch = useCallback(
    (value: string) => {
      setTypedOn(location.key);
      onSearch(value);
    },
    [location.key, onSearch],
  );
  return { ...search, onSearch: typeSearch, typing: typedOn === location.key };
}

function useSubjectTopics(subject: string | undefined, searchTerm: string) {
  const filtersTopics = useHoldsEveryTopic(subject);
  const settledSearch = useTopicSearch(subject, filtersTopics ? '' : searchTerm);
  const serverSearch = filtersTopics ? '' : settledSearch;
  const topics = usePublishedTopics(subject ?? '', serverSearch, filtersTopics ? searchTerm : '');
  return {
    topics,
    search: filtersTopics ? searchTerm : serverSearch,
    searchPending: !filtersTopics && searchTerm !== serverSearch,
  };
}

function useTopicSearch(subject: string | undefined, query: string) {
  const term = subject ? query : '';
  const [settled, setSettled] = useState({ subject, term });
  if (settled.subject !== subject) setSettled({ subject, term });
  useEffect(() => {
    if (term === settled.term) return;
    const timer = window.setTimeout(() => setSettled({ subject, term }), SERVER_SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [subject, term, settled.term]);
  return settled.subject === subject ? settled.term : term;
}

function useHoldsEveryTopic(subject: string | undefined) {
  const client = useQueryClient();
  const { publishedTopicsQuery } = usePublicContentQueries();
  if (!subject) return false;
  return client.getQueryData(publishedTopicsQuery(subject, '').queryKey)?.pages.at(-1)?.nextCursor === null;
}

function usePublishedTopics(subject: string, search: string, filter: string) {
  const { publishedTopicsQuery } = usePublicContentQueries();
  const term = filter.toLowerCase();
  const select = useCallback(
    (topics: InfiniteData<PublicSetPage, string | undefined>) => ({
      ...topics,
      pages: topics.pages.map((page) => ({
        ...page,
        items: page.items.filter(({ title }) => title.toLowerCase().includes(term)),
      })),
    }),
    [term],
  );
  return useInfiniteQuery({ ...publishedTopicsQuery(subject, search), enabled: Boolean(subject), select });
}

function SubjectTopics({
  topics,
  search,
  searchPending,
  stack,
  returnTo,
  onOpen,
  onRestoreFocus,
}: Readonly<{
  topics: ReturnType<typeof usePublishedTopics>;
  search: string;
  searchPending: boolean;
  stack: boolean;
  returnTo?: CatalogPosition;
  onOpen: (event: MouseEvent<HTMLAnchorElement>) => void;
  onRestoreFocus: (link: HTMLAnchorElement) => void;
}>) {
  const { username } = useOutletContext<{ username: string }>();
  const saved = useSavedReviewerKeys(username);
  const savedKeys = useMemo(() => new Set(saved.data), [saved.data]);
  const items = useMemo<CollectionLinkItem[]>(
    () =>
      topics.data?.pages.flatMap((page) =>
        page.items.map((set) => ({
          id: set.setKey,
          title: set.title,
          to: setPath(set.setKey),
          state: OPENED_FROM_PUBLISHED,
          countLabel: cardCountLabel(set.cardCount),
          icon: <CollectionIcon kind="topic" />,
          saved: true,
          inLibrary: savedKeys.has(set.setKey),
        })),
      ) ?? [],
    [topics.data, savedKeys],
  );
  const { fetchNextPage, hasNextPage, isFetching, isError } = topics;
  const canLoadMore = hasNextPage && !isFetching && !isError && !searchPending;
  const loadMore = useCallback(() => {
    void fetchNextPage({ cancelRefetch: false });
  }, [fetchNextPage]);
  const restoredIndex = items.findIndex(({ id }) => id === returnTo?.setKey);
  const pageCount = topics.data?.pages.length ?? 0;
  const restoringTopic = returnTo && restoredIndex < 0 && pageCount < returnTo.pageCount && hasNextPage && !isError;
  useEffect(() => {
    if (restoringTopic && canLoadMore) loadMore();
  }, [restoringTopic, canLoadMore, loadMore]);
  if (searchPending || topics.isPending || restoringTopic) {
    return (
      <WhenSlow>
        <LoadingPlaceholder kind="collection" blue stack={stack} showField={false}>
          Loading topics…
        </LoadingPlaceholder>
      </WhenSlow>
    );
  }

  const focusId = returnTo ? items[Math.max(0, restoredIndex)]?.id : undefined;
  return (
    <CollectionStackContext value={stack}>
      <div className="reviewer-collections loading-reveal" data-stack={stack || undefined}>
        {items.length > 0 && (
          <>
            <CollectionCarousel
              kind="topics"
              fillsScreen
              items={items}
              restartKey={search}
              startIndex={Math.max(0, restoredIndex)}
              focusId={focusId}
              onRestoreFocus={onRestoreFocus}
              onOpen={onOpen}
              onNearEnd={canLoadMore ? loadMore : undefined}
            />
            <CollectionTiles
              kind="topics"
              items={items}
              focusId={focusId}
              onRestoreFocus={onRestoreFocus}
              onOpen={onOpen}
              onNearEnd={canLoadMore ? loadMore : undefined}
            />
          </>
        )}
        {topics.isFetchingNextPage && <LoadMoreStatus className="mt-3">Loading more topics…</LoadMoreStatus>}
        {items.length === 0 &&
          !topics.isError &&
          (search ? (
            <SearchResultStatus>No matching topics.</SearchResultStatus>
          ) : (
            <output className="block text-muted">No matching topics.</output>
          ))}
        {topics.isError && (
          <InlineRetryPanel
            className="mt-3"
            message="Topics couldn’t load."
            onRetry={() => void (topics.isFetchNextPageError ? topics.fetchNextPage() : topics.refetch())}
            disabled={topics.isFetching}
          />
        )}
      </div>
    </CollectionStackContext>
  );
}
