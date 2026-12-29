import { createContext, useContext, useId, type ReactNode } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useOutletContext } from 'react-router';
import {
  ReviewFailure,
  type RatingRequest,
  type ReviewGateway,
  type ReviewSelection,
  type StudyQueue,
} from '../application/reviews';
import { untilNextStudyDay } from '../../../shared/product/studyRules';
import { deckKeys, libraryKeys, pendingLoginKey, reviewKeys } from '../../../shared/cache/queryKeys';
import { lastWriteTime } from '../../../shared/http/lastWrite';
import { markStudiedToday } from './lastToday';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';

const ReviewContext = createContext<ReviewGateway | null>(null);
export function ReviewProvider({ gateway, children }: Readonly<{ gateway: ReviewGateway; children: ReactNode }>) {
  return <ReviewContext value={gateway}>{children}</ReviewContext>;
}
export function useReviewGateway() {
  const gateway = useContext(ReviewContext);
  if (!gateway) throw new Error('ReviewProvider is missing');
  return gateway;
}

function todayKey(username: string, selection?: ReviewSelection, pausedTopic?: string) {
  if (selection) return reviewKeys.topic(username, selection.topic, selection.includeNew);
  return pausedTopic ? [...pausedTodayKey(username), pausedTopic] : reviewKeys.today(username);
}

function pausedTodayKey(username: string) {
  return [...reviewKeys.today(username), 'paused'];
}

/** The server adds the paused topic's counts to the same summary, so the answer also serves a page without one. */
function summaryReadWithPausedTopic(client: QueryClient, username: string) {
  return client.getQueryCache().find<StudyQueue>({
    queryKey: pausedTodayKey(username),
    exact: false,
    predicate: ({ state }) => state.data !== undefined && !state.isInvalidated,
  })?.state;
}

// Every change the learner makes in this tab invalidates Today, so only a change from another tab or device, or a
// card coming due, can wait this long.
const RECENT_TODAY_MS = 30_000;
/** Long enough for the tap that follows a preload. */
const JUST_PRELOADED_MS = 5_000;

/** Today's summary stays cached per learner. A return visit shows it at once and refreshes it. */
export function useTodayQueue(selection?: ReviewSelection, enabled = true, pausedTopic?: string) {
  const { username } = useOutletContext<{ username: string }>();
  return useTodayQueueFor(username, selection, enabled, pausedTopic);
}

export function useRecentTodayQueue() {
  const { username } = useOutletContext<{ username: string }>();
  return useTodayRead(username, { enabled: true, refetchOnMount: true });
}

export function useTodayQueueFor(username: string, selection?: ReviewSelection, enabled = true, pausedTopic?: string) {
  return useTodayRead(username, { selection, enabled, pausedTopic, refetchOnMount: 'always' });
}

function useTodayRead(
  username: string,
  {
    selection,
    enabled,
    pausedTopic,
    refetchOnMount,
  }: Readonly<{ selection?: ReviewSelection; enabled: boolean; pausedTopic?: string; refetchOnMount: true | 'always' }>,
) {
  const gateway = useReviewGateway();
  const client = useQueryClient();
  const readsPlainSummary = enabled && !selection && !pausedTopic;
  const alreadyRead = () => (readsPlainSummary ? summaryReadWithPausedTopic(client, username) : undefined);
  return useQuery({
    queryKey: todayKey(username, selection, pausedTopic),
    initialData: () => alreadyRead()?.data,
    initialDataUpdatedAt: () => alreadyRead()?.dataUpdatedAt,
    queryFn: () => gateway.queue(username, selection, true, pausedTopic),
    enabled,
    retry: false,
    networkMode: 'always',
    staleTime: RECENT_TODAY_MS,
    refetchOnMount: client.getQueryData(pendingLoginKey) === username ? false : refetchOnMount,
    refetchInterval: ({ state }) => {
      const studyDay = untilNextStudyDay();
      const expiry = state.data?.recoveryRefreshAfterMs;
      if (state.status === 'error' || expiry == null) return studyDay;
      return Math.min(studyDay, Math.max(1_000, state.dataUpdatedAt + expiry - Date.now()));
    },
  });
}

function acesRead(gateway: ReviewGateway, username: string) {
  return {
    queryKey: reviewKeys.aces(username),
    queryFn: ({ signal }: { signal: AbortSignal }) => gateway.aces(username, signal),
    retry: false,
    networkMode: 'always',
  } as const;
}

/** Starts loading Wins as a finger or the pointer reaches a link to it, so less is left to wait for after the tap. */
export function usePreloadAces() {
  const { username } = useOutletContext<{ username: string }>();
  const gateway = useReviewGateway();
  const client = useQueryClient();
  return () => {
    void import('./AcesPage').catch(() => {
      // The route error boundary handles a failed download if the page opens.
    });
    void client.query({ ...acesRead(gateway, username), staleTime: RECENT_TODAY_MS }).catch(() => {
      // Wins reads again when it opens, and shows the problem there.
    });
  };
}

/** A rating can still be saving during a preload, so counts from before the last write don't stand. */
function isJustPreloaded(loadedAt: number) {
  return Date.now() - loadedAt < JUST_PRELOADED_MS && loadedAt >= lastWriteTime();
}

export function useAces() {
  const { username } = useOutletContext<{ username: string }>();
  const gateway = useReviewGateway();
  return useQuery({
    ...acesRead(gateway, username),
    refetchOnMount: ({ state }) => (isJustPreloaded(state.dataUpdatedAt) ? false : 'always'),
    refetchInterval: untilNextStudyDay,
  });
}

export function sessionExpired(error: Error | null) {
  return error instanceof ReviewFailure && error.kind === 'signed-out';
}

export function useTodayOverview(pausedTopic: string | null, justRead: boolean, enabled: boolean) {
  const { username } = useOutletContext<{ username: string }>();
  const refetchOnMount = justRead ? true : 'always';
  const query = useTodayRead(username, { enabled, pausedTopic: pausedTopic ?? undefined, refetchOnMount });
  const needsFallback = pausedTopic !== null && query.isError && !sessionExpired(query.error);
  const fallback = useTodayRead(username, { enabled: needsFallback, refetchOnMount });
  return {
    query,
    overview: query.data ?? (pausedTopic !== null ? fallback.data : undefined),
    loading: query.isPending || (needsFallback && fallback.isPending),
    signedOut: sessionExpired(query.error) || (needsFallback && sessionExpired(fallback.error)),
  };
}

/** Refreshes Today and deck progress after a sent rating settles, including when the learner already left the batch. */
export function useSubmitRating() {
  const gateway = useReviewGateway();
  const queryClient = useQueryClient();
  const { username } = useOutletContext<{ username: string }>();
  return async (cardId: string, input: RatingRequest) => {
    const today = { queryKey: reviewKeys.today(username) };
    const deckPages = { queryKey: deckKeys.allCardPages(username) };
    const savedPages = { queryKey: libraryKeys.cardPagesOf(username) };
    queryClient.removeQueries(reviewKeys.todayQueues(username));
    try {
      const result = await gateway.rate(cardId, input);
      markStudiedToday(username);
      return result;
    } finally {
      // A visit to Today or a deck may have started a read before this rating committed.
      await Promise.all([
        queryClient.cancelQueries(today),
        queryClient.cancelQueries(deckPages),
        queryClient.cancelQueries(savedPages),
      ]);
      void queryClient.invalidateQueries(today);
      void queryClient.invalidateQueries(deckPages);
      void queryClient.invalidateQueries(savedPages);
    }
  };
}

/** A review batch always starts from its own fresh queue. A later visit never reuses it. */
export function useBatchQueue(selection: ReviewSelection) {
  const gateway = useReviewGateway();
  const interactionsPaused = useContext(InteractionPausedContext);
  const visit = useId();
  const { username } = useOutletContext<{ username: string }>();
  return useQuery({
    queryKey: reviewKeys.batch(username, visit),
    queryFn: () => gateway.queue(username, selection),
    enabled: !interactionsPaused,
    // Confirming the same account can resume this visit without fetching its batch again.
    staleTime: Infinity,
    retry: false,
    networkMode: 'always',
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
}
