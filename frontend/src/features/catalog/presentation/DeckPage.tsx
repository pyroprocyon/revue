import { useQueryClient } from '@tanstack/react-query';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { routeState, type RouteState, type SavedCopy } from '../../../shared/navigation/routeState';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { LibraryBackLink } from '../../../shared/ui/NavigationLink';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { useCallback, useEffect, useState, type ComponentType } from 'react';
import { useLocation, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router';
import type { AccountProfile } from '../../account/application/account';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { DeckFailure, type Deck, type DeckList } from '../application/decks';
import { useHasUnsavedDeckChanges } from './UnsavedDeckChanges';
import { MoreCards } from './MoreCards';
import {
  useDeckCards,
  usePendingDeckDeletion,
  usePracticeSuggestions,
  useSearchesLoadedCards,
  type CardPages,
} from './useDecks';
import { useDeckSessionRecovery } from './useDeckSessionRecovery';
import { useUrlSearch } from './useUrlSearch';
import { usePageCursor } from '../../../shared/navigation/usePageCursor';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { PageControls } from '../../../shared/ui/PageControls';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { LoadingPlaceholder, LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { DECKS_UNAVAILABLE_TEXT, decksUnavailable, decksUnavailableCard } from './decksUnavailable';

const { usePageModule: useDeckContent, preload: preloadDeckContent } = pageModule(() =>
  import('./DeckContent').then(({ DeckContent }) => DeckContent),
);

export { preloadDeckContent };

type DeckPageProps = Readonly<{
  SavedCopyExam: ComponentType<{
    username: string;
    deck: Pick<Deck, 'id' | 'title'>;
    cardCount: number;
    test: NonNullable<SavedCopy['test']>;
    onClose: () => void;
  }>;
}>;

export function DeckPage({ SavedCopyExam }: DeckPageProps) {
  const profile = useOutletContext<AccountProfile>();
  const location = useLocation();
  const { deckId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const { previousPage, nextPage } = usePageCursor();
  const urlTerm = params.get('q')?.trim() ?? '';
  const writeTerm = useCallback(
    (value: string, cleared: boolean) => {
      if (value !== urlTerm) setParams(firstPageWith(params, 'q', value), { replace: !cleared && Boolean(urlTerm) });
    },
    [params, setParams, urlTerm],
  );
  const searchesLoadedCards = useSearchesLoadedCards(deckKeys.cardPage, profile.username, deckId);
  const search = useUrlSearch({
    scope: deckId,
    urlTerm,
    filtersInBrowser: searchesLoadedCards,
    writeUrl: writeTerm,
  });
  const { term } = search;
  const shownParams = term === urlTerm ? params : firstPageWith(params, 'q', term);
  const shownAfter = shownParams.get('after') ?? undefined;
  const cards = useDeckCards(profile.username, deckId, { after: shownAfter, search: term });
  // Starts with the card read, so the suggestion row is ready when the deck first shows.
  const practiceSuggestions = usePracticeSuggestions(profile.username, deckId);
  const client = useQueryClient();
  const editor = useDeckContent();
  const navigate = useNavigate();
  const [arrivalNotice] = useState(() => noticeOnArrival(routeState(location)));
  const [copyWithTest, setCopyWithTest] = useState(() => savedCopyWithTest(routeState(location)));
  // Browsers keep history state across reloads and Back, so an import or a copy is confirmed only on arrival.
  useEffect(() => {
    const { importedCards, savedCopy, ...state } = routeState(location);
    if (importedCards === undefined && savedCopy === undefined) return;
    void navigate(location, { replace: true, state });
  }, [location, navigate]);
  const hasDrafts = useHasUnsavedDeckChanges();
  const hidden = usePendingDeckDeletion(profile.username, deckId);
  const { returnTo, redirect } = useDeckSessionRecovery();
  const signedOut = hasDeckReadFailure(cards.error, 'signed-out');
  if (signedOut && !hasDrafts) {
    return <SessionExpiredRedirect returnTo={returnTo} />;
  }
  const deckIsGone = hidden || hasDeckReadFailure(cards.error, 'not-found');
  const page =
    cards.data?.pages[0] ??
    client
      .getQueriesData<CardPages>({ queryKey: deckKeys.cardPages(profile.username, deckId) })
      .find(([, cached]) => cached)?.[1]?.pages[0];
  const deck = page?.deck;
  const onEarlier = shownAfter === undefined ? undefined : previousPage;
  const canShowCards = page && deck && (!deckIsGone || hasDrafts);
  const waitingForEditor = Boolean(canShowCards && !editor);
  const feedback = (
    <DeckLoadFeedback
      cards={cards}
      term={term}
      deckIsGone={deckIsGone}
      inline={Boolean(canShowCards && editor)}
      waitingForEditor={waitingForEditor}
      onSignIn={() => redirect(returnTo)}
    />
  );

  if (canShowCards && editor) {
    if ('error' in editor) throw editor.error;
    const DeckContent = editor.component;
    return (
      <>
        <DeckContent
          key={`${profile.username}:${deckId}`}
          username={profile.username}
          justCreated={routeState(location).createdDeck === true}
          arrivalNotice={arrivalNotice}
          deck={deck}
          progress={page.progress}
          linkSign={page.linkSign ?? null}
          {...loadedCards(deck, cards.data?.pages)}
          refreshing={cards.isFetching}
          unavailable={deckIsGone}
          practiceSuggestions={practiceSuggestions}
          view={shownParams.toString()}
          after={shownAfter}
          term={term}
          onSearch={search.onSearch}
          onClearSearch={search.onClearSearch}
          searchesLoadedCards={searchesLoadedCards}
          feedback={feedback}
          moreCards={<MoreCards key={shownParams.toString()} cards={cards} onEarlier={onEarlier} />}
          pagination={deckPagination(onEarlier, cards.data?.pages.at(-1)?.nextCursor, nextPage)}
        />
        {copyWithTest && (
          <SavedCopyExam
            username={profile.username}
            deck={deck}
            {...copyWithTest}
            onClose={() => setCopyWithTest(null)}
          />
        )}
      </>
    );
  }
  const summary = cards.isPending
    ? client.getQueryData<DeckList>(deckKeys.list(profile.username))?.items?.find((item) => item.id === deckId)
    : undefined;
  return (
    <WorkspacePage
      title={hidden && !hasDrafts ? 'Deck' : (deck?.title ?? summary?.title ?? 'Deck')}
      subtitle={(cards.isPending || waitingForEditor) && <span aria-hidden="true" className="block min-h-6" />}
      aboveTitle={<LibraryBackLink />}
    >
      {feedback}
    </WorkspacePage>
  );
}

function hasDeckReadFailure(error: Error | null, reason: DeckFailure['reason']) {
  return error instanceof DeckFailure && error.reason === reason;
}

function noticeOnArrival({ importedCards, savedCopy }: RouteState) {
  if (importedCards !== undefined) return `${cardCountLabel(importedCards)} imported.`;
  return savedCopy && !savedCopy.test ? `${cardCountLabel(savedCopy.cardCount)} saved.` : null;
}

function savedCopyWithTest({ savedCopy }: RouteState) {
  return savedCopy?.test ? { cardCount: savedCopy.cardCount, test: savedCopy.test } : null;
}

function loadedCards(deck: Deck, pages: CardPages['pages'] | undefined) {
  return {
    items: pages?.flatMap((batch) => batch.items),
    dueCardIds: deck.archived ? [] : (pages?.flatMap((batch) => batch.dueCardIds) ?? []),
  };
}

function deckPagination(
  onPrevious: (() => void) | undefined,
  nextCursor: string | null | undefined,
  nextPage: (cursor: string) => void,
) {
  if (!onPrevious && !nextCursor) return null;
  return (
    <PageControls
      label="Deck pages"
      labelClassName="max-sm:sr-only @max-[26rem]/deck-tools:sr-only"
      onPrevious={onPrevious}
      onNext={nextCursor ? () => nextPage(nextCursor) : undefined}
    />
  );
}

function firstPageWith(params: URLSearchParams, name: string, value: string) {
  const updated = new URLSearchParams(params);
  if (value) updated.set(name, value);
  else updated.delete(name);
  updated.delete('after');
  return updated;
}

function DeckLoadFeedback({
  cards,
  term,
  deckIsGone,
  inline,
  waitingForEditor,
  onSignIn,
}: Readonly<{
  cards: ReturnType<typeof useDeckCards>;
  term: string;
  deckIsGone: boolean;
  inline: boolean;
  waitingForEditor: boolean;
  onSignIn: () => void;
}>) {
  if (hasDeckReadFailure(cards.error, 'signed-out')) {
    return (
      <InlineRetryPanel
        className="mb-4"
        message="Your session expired. Copy any unsaved text before you sign in again."
        onRetry={onSignIn}
        retryLabel="Sign in again"
      />
    );
  }
  if (cards.isPending || waitingForEditor) {
    const loadingLabel = term ? 'Searching cards…' : 'Loading your deck…';
    return (
      <WhenSlow>
        {inline ? (
          <LoadingStatus>{loadingLabel}</LoadingStatus>
        ) : (
          <LoadingPlaceholder kind="deck">{loadingLabel}</LoadingPlaceholder>
        )}
      </WhenSlow>
    );
  }
  if (!cards.isError || (cards.isFetchNextPageError && !deckIsGone)) return null;
  if (deckIsGone) {
    return (
      <div className="mb-4">
        <ProblemMessage className="mb-4">This deck isn’t in your Library.</ProblemMessage>
      </div>
    );
  }
  if (!cards.data) {
    return (
      <LoadProblemCard
        className="mb-4"
        title={term ? 'Search couldn’t load' : 'Your deck couldn’t load'}
        {...(decksUnavailable(cards.error) && decksUnavailableCard)}
        onRetry={() => void cards.refetch()}
        retrying={cards.isFetching}
      />
    );
  }
  return (
    <InlineRetryPanel
      className="mb-4"
      message={
        decksUnavailable(cards.error)
          ? DECKS_UNAVAILABLE_TEXT
          : 'Couldn’t refresh this deck. The cards below may be out of date.'
      }
      onRetry={() => void cards.refetch()}
      retryLabel={cards.isFetching ? 'Retrying…' : 'Try again'}
      disabled={cards.isFetching}
    />
  );
}
