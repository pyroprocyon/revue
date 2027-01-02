import { useLibraryGateway, useListRefetchOnMount } from './LibraryProvider';
import {
  infiniteQueryOptions,
  queryOptions,
  useInfiniteQuery,
  usePrefetchInfiniteQuery,
  usePrefetchQuery,
  useQuery,
  useQueryClient,
  type InfiniteData,
  type QueryClient,
} from '@tanstack/react-query';
import { useRef, useState } from 'react';
import {
  DeckFailure,
  deckListItems,
  type CardDeletion,
  type Deck,
  type DeckCard,
  type DeckCardPage,
  type DeckCardQuery,
  type DeckFailureReason,
  type DeckGateway,
  type DeckList,
  type PracticeSuggestion,
} from '../application/decks';
import { useDeckGateway } from './DeckProvider';
import { deckKeys, libraryKeys, pendingLoginKey, reviewKeys } from '../../../shared/cache/queryKeys';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { untilNextStudyDay } from '../../../shared/product/studyRules';

export function useDecks(username: string, enabled: boolean) {
  const gateway = useDeckGateway();
  const refetchOnMount = useListRefetchOnMount();
  return useQuery({
    refetchOnMount: (query) => !query.state.data?.items || refetchOnMount(query),
    select: deckListItems,
    queryKey: deckKeys.list(username),
    queryFn: ({ signal }) => gateway.list(username, signal),
    enabled,
    retry: false,
  });
}

export function usePendingDeckDeletion(username: string, deckId: string) {
  const gateway = useDeckGateway();
  return (
    useQuery({
      queryKey: deckKeys.list(username),
      queryFn: ({ signal }) => gateway.list(username, signal),
      select: (list) => list.undoableDeletions.some(({ deckIds }) => deckIds.includes(deckId)),
      enabled: false,
    }).data === true
  );
}

const EVERY_CARD: DeckCardQuery = { search: '' };

type CardPageKey = (username: string, id: string, query: DeckCardQuery) => readonly unknown[];

export function useSearchesLoadedCards(pageKey: CardPageKey, username: string, id: string) {
  const client = useQueryClient();
  return holdsEveryCard(client.getQueryData<CardPages>(pageKey(username, id, EVERY_CARD)));
}

/** The server can take seconds to answer while its database wakes, so a collection loaded in full is filtered here. */
function useCardPageOptions(
  pageKey: CardPageKey,
  username: string,
  id: string,
  query: DeckCardQuery,
  read: DeckGateway['cards'],
) {
  const searchesLoadedCards = useSearchesLoadedCards(pageKey, username, id);
  const everyCardKey = pageKey(username, id, EVERY_CARD);
  const filtersLoadedCards = !query.after && Boolean(query.search) && searchesLoadedCards;
  if (!filtersLoadedCards) return cardPageOptions(pageKey(username, id, query), username, id, query, read);
  return {
    ...cardPageOptions(everyCardKey, username, id, EVERY_CARD, read),
    select: (cards: CardPages) => onlyMatchingCards(cards, query),
  };
}

export function useSavedSetCards(username: string, setId: string, query: DeckCardQuery, enabled: boolean) {
  const gateway = useLibraryGateway();
  return useInfiniteQuery({
    ...useCardPageOptions(libraryKeys.cardPage, username, setId, query, gateway.cards),
    enabled,
  });
}

function cardPageOptions(
  queryKey: readonly unknown[],
  username: string,
  id: string,
  query: DeckCardQuery,
  read: DeckGateway['cards'],
) {
  return infiniteQueryOptions({
    queryKey,
    initialPageParam: query.after,
    queryFn: async ({ pageParam, signal }) => ({
      ...(await read(username, id, { ...query, after: pageParam }, signal)),
      search: query.search ?? '',
    }),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    retry: false,
    refetchInterval: untilNextStudyDay,
  });
}

/** A sheet over the deck page sets `reuseLoaded`, because the page has just read the same cards. */
export function useDeckCards(
  username: string,
  deckId: string,
  query: DeckCardQuery,
  { reuseLoaded = false }: Readonly<{ reuseLoaded?: boolean }> = {},
) {
  const gateway = useDeckGateway();
  const options = useCardPageOptions(deckKeys.cardPage, username, deckId, query, gateway.cards);
  const client = useQueryClient();
  const refetchOnMount = !reuseLoaded && client.getQueryData(pendingLoginKey) !== username;
  return useInfiniteQuery({ ...options, refetchOnMount });
}

function practiceSuggestionsOptions(gateway: DeckGateway, username: string, deckId: string) {
  return queryOptions({
    queryKey: deckKeys.practiceSuggestions(username, deckId),
    queryFn: ({ signal }) => gateway.practiceSuggestions(username, deckId, signal),
    retry: false,
  });
}

/** A failed read counts as no suggestions, so Focus practice still opens to the card checklist. */
export function usePracticeSuggestions(username: string, deckId: string): readonly PracticeSuggestion[] | undefined {
  const gateway = useDeckGateway();
  const client = useQueryClient();
  const suggestions = useQuery({
    ...practiceSuggestionsOptions(gateway, username, deckId),
    select: (answer) => answer.items,
    refetchOnMount: client.getQueryData(pendingLoginKey) !== username,
  });
  return suggestions.data ?? (suggestions.isError ? [] : undefined);
}

export function usePrefetchPracticeSuggestions(username: string, deckId: string) {
  const gateway = useDeckGateway();
  usePrefetchQuery(practiceSuggestionsOptions(gateway, username, deckId));
}

export function usePrefetchDeckCards(username: string, deckId: string) {
  const gateway = useDeckGateway();
  usePrefetchInfiniteQuery(
    cardPageOptions(deckKeys.cardPage(username, deckId, EVERY_CARD), username, deckId, EVERY_CARD, gateway.cards),
  );
}

type CachedCardPage = DeckCardPage & { search: string };
export type CardPages = InfiniteData<CachedCardPage, string | undefined>;

export function updateDeckPages(
  client: QueryClient,
  key: readonly unknown[],
  update: (page: CachedCardPage) => CachedCardPage,
) {
  client.setQueriesData<CardPages>(
    { queryKey: key },
    (cached) => cached && { ...cached, pages: cached.pages.map(update) },
  );
}

/** Shows a saved deck change at once, because the refresh that follows can take seconds. */
export async function updateCachedDeck(
  client: QueryClient,
  username: string,
  deckId: string,
  change: Partial<Pick<Deck, 'title' | 'archived'>>,
) {
  const pages = { queryKey: deckKeys.cardPages(username, deckId) };
  const list = { queryKey: deckKeys.list(username) };
  await Promise.all([client.cancelQueries(pages), client.cancelQueries(list)]);
  updateDeckPages(client, pages.queryKey, (page) => ({ ...page, deck: { ...page.deck, ...change } }));
  client.setQueryData<DeckList>(
    list.queryKey,
    (previous) =>
      previous && {
        ...previous,
        items: previous.items?.map((item) => (item.id === deckId ? { ...item, ...change } : item)),
      },
  );
}

export function matchesCardSearch(card: DeckCard, term: string) {
  const search = term.toLowerCase();
  return card.question.toLowerCase().includes(search) || card.answer.toLowerCase().includes(search);
}

function holdsEveryCard(cards: CardPages | undefined): cards is CardPages {
  return cards?.pages.at(-1)?.nextCursor === null;
}

function onlyMatchingCards(cards: CardPages, { search = '' }: DeckCardQuery): CardPages {
  const due = new Set(cards.pages.flatMap((page) => page.dueCardIds));
  const items = cards.pages.flatMap((page) => page.items).filter((card) => matchesCardSearch(card, search));
  const dueCardIds = items.filter((card) => due.has(card.id)).map((card) => card.id);
  const [first] = cards.pages;
  return { pages: [{ ...first, items, dueCardIds, nextCursor: null, search }], pageParams: [undefined] };
}

export function latestCachedCard(client: QueryClient, queryKey: readonly unknown[], card: DeckCard) {
  let latest = card;
  for (const [, cached] of client.getQueriesData<CardPages>({ queryKey })) {
    for (const page of cached?.pages ?? []) {
      const next = page.items.find((item) => item.id === card.id);
      if (next && next.contentVersion > latest.contentVersion) latest = next;
    }
  }
  return latest;
}

export async function updateCachedCards(
  client: QueryClient,
  queryKey: readonly unknown[],
  cardId: string,
  edited?: DeckCard,
) {
  if (edited) {
    await client.cancelQueries({ queryKey });
    updateDeckPages(client, queryKey, (page) => {
      const current = page.items.find((card) => card.id === cardId);
      if (!current || current.contentVersion > edited.contentVersion) return page;
      const items = matchesCardSearch(edited, page.search)
        ? page.items.map((card) => (card.id === cardId ? edited : card))
        : page.items.filter((card) => card.id !== cardId);
      return { ...page, items };
    });
    return;
  }
  await removeCachedCards(client, queryKey, new Set([cardId]));
}

/** The first card changes the page's layout. Showing it before the refresh keeps that change out of the next card. */
export async function showFirstCard(client: QueryClient, queryKey: readonly unknown[], card: DeckCard) {
  await client.cancelQueries({ queryKey });
  client.setQueriesData<CardPages>({ queryKey }, (cached) => {
    const page = cached?.pages[0];
    if (!page || page.deck.cardCount > 0) return cached;
    const withCard = {
      ...page,
      deck: { ...page.deck, cardCount: 1 },
      progress: { ...page.progress, dueCards: 0, newCards: 1 },
      items: matchesCardSearch(card, page.search) ? [card] : [],
      nextCursor: null,
    };
    return { pages: [withCard], pageParams: cached.pageParams.slice(0, 1) };
  });
}

export async function removeCachedCards(
  client: QueryClient,
  queryKey: readonly unknown[],
  removed: ReadonlySet<string>,
) {
  await client.cancelQueries({ queryKey });
  client.setQueriesData<CardPages>({ queryKey }, (cached) => {
    if (!cached) return cached;
    const present = new Set(
      cached.pages.flatMap((page) => page.items.filter((card) => removed.has(card.id)).map((card) => card.id)),
    );
    if (present.size === 0) return cached;
    const pages = cached.pages.map((page) => ({
      ...page,
      deck: { ...page.deck, cardCount: page.deck.cardCount - present.size },
      items: page.items.filter((card) => !removed.has(card.id)),
      dueCardIds: page.dueCardIds.filter((id) => !removed.has(id)),
    }));
    return { ...cached, pages };
  });
}

export type DeckWriteState =
  | { status: 'idle' | 'saving' }
  | {
      status: 'failed';
      reason: DeckFailureReason;
      availableCards?: number;
      retryAfterSeconds?: number;
      blockedWord?: string;
    };

/**
 * Runs one deck or card change at a time and reports success only after the server confirms it.
 * Decks decide Today's cards, so every attempt also discards Today's cached summary.
 */
export function useDeckWrite(scope: {
  username: string;
  reconcileUnknown?: () => Promise<boolean>;
  refreshBeforeReconcile?: boolean;
}) {
  const client = useQueryClient();
  const [state, setState] = useState<DeckWriteState>({ status: 'idle' });
  const busy = useRef(false);

  async function run<T>(
    write: () => Promise<T>,
    onConfirmed: (result: T) => void | Promise<void>,
    formStillOpen: () => boolean = () => true,
  ) {
    if (busy.current) return;
    busy.current = true;
    setState({ status: 'saving' });
    try {
      const result = await write();
      await onConfirmed(result);
      await refreshDecks();
      setState({ status: 'idle' });
    } catch (error) {
      const failure = error instanceof DeckFailure ? error : new DeckFailure('unknown');
      const recovered = await recover(failure);
      // Signing out still shows, because its problem sends the learner to sign in.
      const shown = !recovered && (failure.reason === 'signed-out' || formStillOpen());
      setState(
        shown
          ? {
              status: 'failed',
              reason: failure.reason,
              availableCards: failure.availableCards,
              retryAfterSeconds: failure.retryAfterSeconds,
              blockedWord: failure.blockedWord,
            }
          : { status: 'idle' },
      );
    } finally {
      busy.current = false;
    }
  }

  async function recover(failure: DeckFailure) {
    if (failure.reason === 'signed-out' || failure.reason === 'deletion-unavailable') return false;
    if (failure.reason === 'unknown' && scope.reconcileUnknown) {
      if (scope.refreshBeforeReconcile !== false) await refreshDecks('none');
      return scope.reconcileUnknown();
    }
    await refreshDecks();
    return false;
  }

  function refreshDecks(refetchType: 'active' | 'none' = 'active') {
    return refreshDeckQueries(client, scope.username, refetchType);
  }

  return {
    state,
    saving: state.status === 'saving',
    run,
    refresh: refreshDecks,
    clearProblem: () => setState((current) => (current.status === 'saving' ? current : { status: 'idle' })),
  };
}

export type RecoveryRestoreOptions = Readonly<{ ids?: readonly string[]; waitForList: boolean }>;

function restoreFromReceipt(receipt: CardDeletion | null, ids?: readonly string[]) {
  if (!ids) return receipt?.restoration ?? undefined;
  const visibleIds = new Set(receipt?.restoredCardIds);
  if (!ids.every((id) => visibleIds.has(id))) return;
  return { cardCount: ids.length, deckTitle: receipt?.restoration?.deckTitle };
}

export async function restoreDeletedCards(
  client: QueryClient,
  gateway: DeckGateway,
  username: string,
  deckId: string,
  requestId: string,
  options?: RecoveryRestoreOptions,
) {
  const session = sessionSnapshot();
  const ids = options?.ids;
  let restored: { cardCount: number; deckTitle?: string } | undefined;
  let unconfirmed: DeckFailure | undefined;
  try {
    restored = await gateway.undoCardDeletion(username, deckId, requestId, ids);
  } catch (error) {
    if (sessionSnapshot() !== session) return;
    if (!(error instanceof DeckFailure) || error.reason !== 'unknown') throw error;
    const receipt = await gateway.cardDeletion(username, deckId, requestId).catch(() => null);
    restored = restoreFromReceipt(receipt, ids);
    if (!restored) unconfirmed = error;
  }
  if (sessionSnapshot() !== session) return;
  const recoveryList = { queryKey: deckKeys.recentlyDeleted(username), exact: true };
  await client.cancelQueries(recoveryList);
  if (sessionSnapshot() !== session) return;
  const listRefresh = client.invalidateQueries(recoveryList);
  await refreshDeckQueries(client, username);
  if (options?.waitForList) await listRefresh;
  if (sessionSnapshot() !== session) return;
  if (unconfirmed) throw unconfirmed;
  return restored;
}

export async function refreshDeckQueries(
  client: QueryClient,
  username: string,
  refetchType: 'active' | 'none' = 'active',
) {
  const list = { queryKey: deckKeys.list(username) };
  await Promise.all([client.cancelQueries(list), refreshDeckStudyQueries(client, username)]);
  void client.invalidateQueries({ ...list, refetchType });
}

export async function refreshDeckStudyQueries(client: QueryClient, username: string) {
  const cards = { queryKey: deckKeys.allCardPages(username) };
  const saved = { queryKey: libraryKeys.cardPagesOf(username) };
  const today = { queryKey: reviewKeys.today(username) };
  await Promise.all([client.cancelQueries(cards), client.cancelQueries(saved), client.cancelQueries(today)]);
  client.removeQueries({ queryKey: reviewKeys.of(username), type: 'inactive' });
  void client.invalidateQueries(cards);
  void client.invalidateQueries(saved);
  void client.invalidateQueries(today);
  // Suggestions follow each card's current text, so an edit, deletion or restore can change them.
  void client.invalidateQueries({ queryKey: deckKeys.allPracticeSuggestions(username) });
}
