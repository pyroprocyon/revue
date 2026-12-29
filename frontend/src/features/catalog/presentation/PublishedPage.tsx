import { BookOpen, Plus } from 'lucide-react';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Link, useLocation, useNavigationType, useOutletContext, useSearchParams } from 'react-router';
import { NEW_DECK_PATH, PUBLISHED_PATH, setPath } from '../../../shared/navigation/paths';
import { OPENED_FROM_PUBLISHED } from '../../../shared/navigation/routeState';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { NavigationLink } from '../../../shared/ui/NavigationLink';
import { SearchResultStatus, noMatchesText } from '../../../shared/ui/SearchResultStatus';
import { accentSecondaryButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { FocusRequestContext, InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { CollectionIcon } from '../../../shared/ui/CollectionIcon';
import { LoadingPlaceholder, LoadMoreStatus } from '../../../shared/ui/LoadingFeedback';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { CollectionSearch } from './CollectionSearch';
import { CollectionTiles } from './CollectionGrid';
import { useWideLibrary } from '../../../shared/ui/useWideLibrary';
import type { CollectionLinkItem } from './collectionItem';
import { CollectionCarousel } from './DeckCarousel';
import { ReviewerSubjectIcon } from './ReviewerSubjectIcon';
import { usePublicContentQueries } from './PublicContentProvider';
import { useSavedReviewerKeys } from './useSavedSets';
import { SERVER_SEARCH_DELAY_MS, useUrlSearch } from './useUrlSearch';
import type { PublicSetPage, ReviewerSubject } from '../application/publicContent';
import { BrowseSubjectPanes } from './BrowseSubjectPanes';

const REVIEWERS_HEADING_ID = 'reviewers-heading';
const positionKey = ['published-position'] as const;

type CatalogPosition = { locationKey: string; scrollY: number; setKey: string; pageCount: number };

function browsedSubjects(
  wide: boolean,
  state: Readonly<{
    paneSubject: ReviewerSubject | undefined;
    pending: boolean;
    hasCatalog: boolean;
    requested: string | undefined;
    inView: string | undefined;
    searchTerm: string;
  }>,
) {
  if (wide) return wideSubjects(state.paneSubject);
  return stackedSubjects(state.pending, state.hasCatalog, state.requested, state.inView, state.searchTerm);
}

function wideSubjects(paneSubject: ReviewerSubject | undefined) {
  return { subjectHeading: undefined, paneSubject, subjectForAccent: paneSubject?.subject, topicSearchTerm: '' };
}

function stackedSubjects(
  pending: boolean,
  hasCatalog: boolean,
  requested: string | undefined,
  inView: string | undefined,
  topicSearchTerm: string,
) {
  return {
    subjectHeading: pending ? requested : inView,
    paneSubject: undefined,
    subjectForAccent: hasCatalog ? inView : requested,
    topicSearchTerm,
  };
}

function browseView({
  wide,
  subjectCount,
  matchCount,
  showSubjects,
  selected,
}: Readonly<{
  wide: boolean;
  subjectCount: number;
  matchCount: number;
  showSubjects: boolean;
  selected: ReviewerSubject | undefined;
}>) {
  const panes = wide && subjectCount > 0;
  const stacked = !panes;
  return {
    panes,
    stackedSearch: stacked,
    stackedSubjects: stacked && showSubjects,
    stackedTopics: stacked && Boolean(selected),
    noStackedMatch: stacked && !selected && subjectCount > 0 && matchCount === 0,
  };
}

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
  const wide = useWideLibrary();
  const { typing, ...search } = useBrowseSearch(requestedSubject ?? '', subjectSearchKey(wide, requestedSubject));
  const searchTerm = search.term.trim();
  const term = searchTerm.toLocaleLowerCase();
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
  const { subjectHeading, paneSubject, subjectForAccent, topicSearchTerm } = browsedSubjects(wide, {
    paneSubject: selected ?? matches[0],
    pending: catalog.isPending,
    hasCatalog,
    requested: requestedSubject,
    inView: subjectInView,
    searchTerm,
  });
  const topicSearch = useSubjectTopics(subjectForAccent, topicSearchTerm);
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
  const collectionPath = collectionParams.size ? `${PUBLISHED_PATH}?${collectionParams}` : PUBLISHED_PATH;

  const items = matches.map(({ subject, topicCount }) => {
    const subjectParams = new URLSearchParams({ subject });
    if (search.term) subjectParams.set('subjectSearch', search.term);
    return {
      id: subject,
      title: subject,
      to: `${PUBLISHED_PATH}?${subjectParams}`,
      countLabel: `${topicCount} ${topicCount === 1 ? 'topic' : 'topics'}`,
      icon: <ReviewerSubjectIcon subject={subject} />,
      saved: true,
    };
  });
  const view = browseView({ wide, subjectCount: subjects.length, matchCount: matches.length, showSubjects, selected });
  const canSearch = catalog.isPending || subjects.length > 0;
  const searchTarget = subjectHeading ? 'topic' : 'subject';
  const subjectSearchField = canSearch && (
    <CollectionSearch
      label="Search subjects"
      placeholder="Search subjects"
      clearLabel="Clear subject search"
      value={search.term}
      onChange={search.onSearch}
      onClear={search.onClearSearch}
      inputRef={searchInput}
    />
  );
  function chooseSubject(subject: string) {
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('q');
        if (search.term) next.set('subjectSearch', search.term);
        else next.delete('subjectSearch');
        next.set('subject', subject);
        return next;
      },
      { replace: true },
    );
  }
  const searchLabel = `Search ${searchTarget}s`;
  const headerControls = view.stackedSearch && canSearch && (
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
      className={wide ? undefined : subjectForAccent && 'reviewer-topics'}
      headingId={REVIEWERS_HEADING_ID}
      headingIcon={subjectHeading && <ReviewerSubjectIcon subject={subjectHeading} />}
      aboveTitle={
        subjectHeading && (
          <NavigationLink
            to={collectionPath}
            back
            className="-ml-2"
            onClick={() => setLastOpenedSubject(subjectHeading)}
          >
            Reviewers
          </NavigationLink>
        )
      }
      focusHeading={!returning && !restoreSubject && navigationType !== 'REPLACE' && !typing}
      headerControls={headerControls}
      pinnedHeader
    >
      {catalog.isPending && (
        <WhenSlow>
          <LoadingPlaceholder kind="collection" blue showField={false}>
            {requestedSubject ? 'Loading topics…' : 'Loading reviewers…'}
          </LoadingPlaceholder>
        </WhenSlow>
      )}
      {catalog.isError && !hasCatalog && (
        <LoadProblemCard title="Reviewers couldn’t load" onRetry={() => void catalog.refetch()} />
      )}
      {hasCatalog && subjects.length === 0 && (
        <MessageCard
          className="screen-enter"
          icon={BookOpen}
          title="No reviewers yet"
          actions={
            <Link to={NEW_DECK_PATH} className={indigoGlassButton}>
              <Plus aria-hidden="true" className="size-5 shrink-0" />
              Create a deck
            </Link>
          }
        >
          You can study your own cards in the meantime.
        </MessageCard>
      )}
      {view.panes && (
        <BrowseSubjectPanes
          subjects={matches}
          selected={paneSubject?.subject}
          searchField={subjectSearchField}
          searchTerm={searchTerm}
          onClearSearch={search.onClearSearch}
          onChoose={chooseSubject}
        >
          <SubjectTopics
            key={paneSubject?.subject}
            topics={topics}
            search=""
            searchPending={false}
            onClearSearch={search.onClearSearch}
            tilesOnly
            onOpen={rememberTopic}
            onRestoreFocus={restoreTopic}
          />
        </BrowseSubjectPanes>
      )}
      {view.stackedSubjects && (
        <div className="reviewer-collections loading-reveal">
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
      )}
      {view.stackedTopics && (
        <SubjectTopics
          key={requestedSubject}
          topics={topics}
          search={topicSearch.search}
          searchPending={topicSearch.searchPending}
          onClearSearch={search.onClearSearch}
          returnTo={returning ? catalogPosition : undefined}
          onOpen={rememberTopic}
          onRestoreFocus={restoreTopic}
        />
      )}
      {view.noStackedMatch && (
        <SearchResultStatus onClear={search.onClearSearch}>{noMatchesText('subjects', searchTerm)}</SearchResultStatus>
      )}
    </WorkspacePage>
  );
}

function subjectSearchKey(wide: boolean, subject: string | undefined) {
  return wide && subject ? 'subjectSearch' : 'q';
}

function useBrowseSearch(scope: string, key: string) {
  const [params, setParams] = useSearchParams();
  const location = useLocation();
  const writeQuery = useCallback(
    (value: string) =>
      setParams(
        (current) => {
          if (value) current.set(key, value);
          else current.delete(key);
          return current;
        },
        { replace: true },
      ),
    [key, setParams],
  );
  const search = useUrlSearch({ scope, urlTerm: params.get(key) ?? '', filtersInBrowser: true, writeUrl: writeQuery });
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
  onClearSearch,
  tilesOnly = false,
  returnTo,
  onOpen,
  onRestoreFocus,
}: Readonly<{
  topics: ReturnType<typeof usePublishedTopics>;
  search: string;
  searchPending: boolean;
  onClearSearch: () => void;
  tilesOnly?: boolean;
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
        <LoadingPlaceholder kind="collection" blue showField={false}>
          Loading topics…
        </LoadingPlaceholder>
      </WhenSlow>
    );
  }

  const focusId = returnTo ? items[Math.max(0, restoredIndex)]?.id : undefined;
  return (
    <div className="reviewer-collections loading-reveal">
      {items.length > 0 && (
        <>
          {!tilesOnly && (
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
          )}
          <CollectionTiles
            alwaysShown={tilesOnly}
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
          <SearchResultStatus onClear={onClearSearch}>{noMatchesText('topics', search)}</SearchResultStatus>
        ) : (
          <MessageCard
            icon={BookOpen}
            title="No topics here yet"
            actions={
              !tilesOnly && (
                <Link to={PUBLISHED_PATH} className={accentSecondaryButton}>
                  See all subjects
                </Link>
              )
            }
          >
            Try another subject.
          </MessageCard>
        ))}
      {topics.isError && items.length === 0 && (
        <LoadProblemCard
          className="mt-3"
          title="Topics couldn’t load"
          onRetry={() => void topics.refetch()}
          retrying={topics.isFetching}
        />
      )}
      {topics.isError && items.length > 0 && (
        <InlineRetryPanel
          className="mt-3"
          message="Topics couldn’t load."
          onRetry={() => void (topics.isFetchNextPageError ? topics.fetchNextPage() : topics.refetch())}
          disabled={topics.isFetching}
        />
      )}
    </div>
  );
}
