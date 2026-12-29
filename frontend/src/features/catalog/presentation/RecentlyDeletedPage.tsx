import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import { Layers, ListChecks, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useOutletContext } from 'react-router';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { deckPath, LIBRARY_PATH, RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { LoadProblemCard } from '../../../shared/ui/LoadProblemCard';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { LibraryBackLink } from '../../../shared/ui/NavigationLink';
import { PageControls } from '../../../shared/ui/PageControls';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';
import { accentSecondaryButton } from '../../../shared/ui/buttonStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { cardRestorationNotice } from './CardDeletionNotices';
import {
  DeckFailure,
  type RecentlyDeleted,
  type RecentCardDeletion,
  type RecentDeckDeletion,
} from '../application/decks';
import { refreshDeckQueries, restoreDeletedCards } from './useDecks';
import { useDeckGateway } from './DeckProvider';
import { RecoveryBatchSelection } from './RecoveryBatchSelection';
import { applyRestoration, deckRestorationTitle } from './deckRestoration';
import type { LibraryBrowsing } from './LibraryBrowsingLayout';

const headingId = 'recently-deleted-heading';
const minute = 60_000;
const hour = 60 * minute;
const pageSize = 50;
type RecoveryEntry = RecentDeckDeletion | RecentCardDeletion;
type RestoreRequest = { entry: RecoveryEntry; ids?: readonly string[] };

export function RecentlyDeletedPage() {
  const { username } = useOutletContext<LibraryBrowsing>();
  const gateway = useDeckGateway();
  const client = useQueryClient();
  const navigate = useNavigate();
  const queryKey = deckKeys.recentlyDeleted(username);
  const deleted = useQuery({ queryKey, queryFn: ({ signal }) => gateway.recentlyDeleted(username, signal) });
  const { entries, localTime } = useRecoveryEntries(deleted, username);
  const [pageIndex, setPageIndex] = useState(0);
  const lastPage = Math.max(0, Math.ceil(entries.length / pageSize) - 1);
  const page = Math.min(pageIndex, lastPage);
  if (pageIndex !== page) setPageIndex(page);
  const visibleEntries = entries.slice(page * pageSize, (page + 1) * pageSize);
  function turnPage(index: number) {
    setPageIndex(index);
    document.getElementById(headingId)?.focus();
  }

  const restore = useMutation({
    async mutationFn({ entry, ids }: RestoreRequest) {
      const { requestId } = entry;
      const session = sessionSnapshot();
      const recovery = { ids, waitForList: true };
      if ('deckId' in entry) {
        const restored = await restoreDeletedCards(client, gateway, username, entry.deckId, requestId, recovery);
        if (!restored || sessionSnapshot() !== session) return;
        return {
          session,
          ...cardRestorationNotice(restored.cardCount),
          detail: restored.cardCount && restored.deckTitle ? `Back in ${restored.deckTitle}.` : undefined,
          deckId: restored.cardCount ? entry.deckId : undefined,
        };
      }
      const decks = await gateway.undoDeletion(username, requestId, ids).catch(async (error: unknown) => {
        if (error instanceof DeckFailure && error.reason === 'unknown' && sessionSnapshot() === session) {
          await refreshDeckQueries(client, username);
        }
        throw error;
      });
      if (sessionSnapshot() !== session) return;
      await applyRestoration(client, username, requestId, decks, session, recovery);
      if (sessionSnapshot() !== session || !decks.length) return;
      return {
        session,
        tone: 'success' as const,
        title: deckRestorationTitle(decks.length),
        detail: 'Back in My decks.',
        deckId: decks.length === 1 ? decks[0]?.id : undefined,
      };
    },
    onError: (error, { entry }) => {
      if ('deckId' in entry && error instanceof DeckFailure && error.reason === 'unknown') return;
      return client.invalidateQueries({ queryKey, exact: true });
    },
  });
  const restored = restore.data;
  useToastFeedback(restored?.tone ?? 'success', restored?.title ?? null, {
    detail: restored?.detail,
    identity: restored,
    action: restored?.deckId
      ? {
          label: 'Open deck',
          run: () => {
            if (restored.deckId && sessionSnapshot() === restored.session) return navigate(deckPath(restored.deckId));
          },
        }
      : undefined,
  });
  const error = deleted.error ?? restore.error;
  const reason = error instanceof DeckFailure ? error.reason : null;
  if (reason === 'signed-out') return <SessionExpiredRedirect returnTo={RECENTLY_DELETED_PATH} />;
  const loading = deleted.isPending || (deleted.isFetching && entries.length === 0);

  return (
    <WorkspacePage
      title="Recently deleted"
      headingId={headingId}
      aboveTitle={<LibraryBackLink />}
      subtitle="Restore deleted decks and cards within 24 hours."
      pinnedHeader
    >
      <div className="mx-auto grid w-full max-w-page gap-3">
        {loading && <LoadingPlaceholder kind="rows">Loading Recently deleted…</LoadingPlaceholder>}
        {deleted.isError && !deleted.data && (
          <LoadProblemCard
            title="Recently deleted couldn’t load"
            onRetry={() => void deleted.refetch()}
            retrying={deleted.isFetching}
          />
        )}
        {deleted.isError && deleted.data && (
          <InlineRetryPanel
            message="Recently deleted couldn’t refresh. Check your connection and try again."
            onRetry={() => void deleted.refetch()}
            disabled={deleted.isFetching}
          />
        )}
        {restore.isError && (
          <ProblemMessage>
            {reason === 'undo-expired'
              ? 'The 24-hour recovery window has ended.'
              : 'Revue couldn’t confirm the restore. Check the list and try again.'}
          </ProblemMessage>
        )}
        {deleted.isSuccess &&
          !loading &&
          (entries.length ? (
            <>
              <ul className="divide-y divide-line rounded-card pearl-card p-[min(0.75rem,12px)]">
                {visibleEntries.map(({ entry, deadline }) => (
                  <RecoveryRow
                    key={`${'deckId' in entry ? entry.deckId : 'deck'}-${entry.requestId}`}
                    entry={entry}
                    username={username}
                    timeLeft={timeRemaining(deadline - localTime)}
                    saving={restore.isPending && restore.variables?.entry.requestId === entry.requestId}
                    disabled={restore.isPending}
                    onRestore={(ids, afterRestore) => restore.mutate({ entry, ids }, { onSettled: afterRestore })}
                  />
                ))}
              </ul>
              {lastPage > 0 && (
                <div className="mt-4 flex justify-end">
                  <PageControls
                    label="Recently deleted pages"
                    onPrevious={page > 0 ? () => turnPage(page - 1) : undefined}
                    onNext={page < lastPage ? () => turnPage(page + 1) : undefined}
                  />
                </div>
              )}
            </>
          ) : (
            <MessageCard
              icon={Trash2}
              title="Nothing to restore"
              actions={
                <Link to={LIBRARY_PATH} className={accentSecondaryButton}>
                  Open Library
                </Link>
              }
            >
              Decks and cards you delete stay here for 24 hours.
            </MessageCard>
          ))}
      </div>
    </WorkspacePage>
  );
}

function timeRemaining(ms: number) {
  if (ms < minute) return 'Less than a minute left';
  const unit = ms >= hour ? 'hour' : 'minute';
  const duration = unit === 'hour' ? hour : minute;
  const count = Math.floor(ms / duration);
  return `${count} ${unit}${count === 1 ? '' : 's'} left`;
}

function useRecoveryEntries(
  { data, dataUpdatedAt, refetch }: Pick<UseQueryResult<RecentlyDeleted>, 'data' | 'dataUpdatedAt' | 'refetch'>,
  username: string,
) {
  const [observedTime, setObservedTime] = useState(0);
  const checkedExpiry = useRef<string>(null);
  const localTime = Math.max(dataUpdatedAt, observedTime);
  const deadlines = useMemo(() => {
    if (!data) return [];
    const serverTime = Date.parse(data.serverTime);
    return [...data.decks, ...(data.cards ?? [])]
      .map((entry) => {
        const remaining = Date.parse(entry.undoUntil) - serverTime;
        // The server can sample its clock at any point in the client's round trip.
        return { entry, checkAt: data.requestedAt + remaining, deadline: dataUpdatedAt + remaining };
      })
      .sort((a, b) => b.deadline - a.deadline);
  }, [data, dataUpdatedAt]);
  const rows = deadlines.filter(({ deadline }) => deadline > localTime);
  const earliest = rows.at(-1);
  const deadline = earliest?.deadline;
  const checkAt = earliest?.checkAt;
  const expiresNext = earliest?.entry.undoUntil;

  useEffect(() => {
    if (deadline === undefined || checkAt === undefined || !expiresNext) return;
    const session = sessionSnapshot();
    const key = `${username}:${expiresNext}`;
    const shouldCheck = checkAt > dataUpdatedAt && checkedExpiry.current !== key;
    const nextMinute = (Math.floor(localTime / minute) + 1) * minute;
    const finalMinute = deadline - minute + 1;
    const nextCheck = shouldCheck && checkAt > localTime ? checkAt : deadline;
    const nextUpdate = Math.min(nextMinute, nextCheck, finalMinute > localTime ? finalMinute : deadline);
    const update = (now: number) => {
      setObservedTime(now);
      if (
        shouldCheck &&
        now >= checkAt &&
        now < deadline &&
        checkedExpiry.current !== key &&
        sessionSnapshot() === session
      ) {
        checkedExpiry.current = key;
        void refetch();
      }
    };
    const onVisible = () => {
      if (document.visibilityState === 'visible') update(Date.now());
    };
    const timer = setTimeout(() => update(Math.max(nextUpdate, Date.now())), Math.max(0, nextUpdate - Date.now()));
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [checkAt, dataUpdatedAt, deadline, expiresNext, localTime, refetch, username]);
  return { entries: rows, localTime };
}

function focusHeadingIfLost(leaving?: HTMLElement | null) {
  const focused = document.activeElement;
  if (focused === document.body || (leaving && focused === leaving)) document.getElementById(headingId)?.focus();
}

function recoveryDetails(entry: RecoveryEntry) {
  const cards = cardCountLabel(entry.cardCount);
  if ('deckId' in entry) {
    const single = entry.cardCount === 1;
    return {
      title: (single && entry.firstQuestion) || cards,
      caption: single ? `Card · ${entry.deckTitle}` : entry.deckTitle,
      Icon: ListChecks,
    };
  }
  const single = entry.deckCount === 1;
  const firstTitle = entry.firstTitle ?? 'Deck';
  return {
    title: single ? firstTitle : `${entry.deckCount} decks`,
    caption: single ? `Deck · ${cards}` : cards,
    Icon: Layers,
  };
}

function RecoveryRow({
  entry,
  username,
  timeLeft,
  saving,
  disabled,
  onRestore,
}: Readonly<{
  entry: RecoveryEntry;
  username: string;
  timeLeft: string;
  saving: boolean;
  disabled: boolean;
  onRestore: (ids: readonly string[] | undefined, afterRestore: () => void) => void;
}>) {
  const { title, caption, Icon } = recoveryDetails(entry);
  const batchLabel = 'deckId' in entry ? `${title} from ${entry.deckTitle}` : title;
  const [choosing, setChoosing] = useState(false);
  const restoreButton = useRef<HTMLButtonElement>(null);
  const count = 'deckId' in entry ? entry.cardCount : entry.deckCount;
  const isBatch = count > 1;

  function restoreSingle() {
    onRestore(entry.firstId ? [entry.firstId] : undefined, () => focusHeadingIfLost(restoreButton.current));
  }

  function restoreChosen(ids: readonly string[]) {
    onRestore(ids, () => {
      setChoosing(false);
      requestAnimationFrame(() => focusHeadingIfLost(restoreButton.current));
    });
  }

  function stopChoosing() {
    setChoosing(false);
    requestAnimationFrame(() => restoreButton.current?.focus());
  }

  useEffect(() => {
    if (!choosing) return;
    return () => {
      requestAnimationFrame(() => focusHeadingIfLost());
    };
  }, [choosing]);

  return (
    <li className="py-3">
      <div className="flex flex-wrap items-center gap-[min(0.75rem,12px)]">
        <span className="grid size-[min(2.25rem,36px)] shrink-0 place-items-center rounded-inset bg-accent-soft text-accent">
          <Icon aria-hidden="true" className="size-4" />
        </span>
        <div className="min-w-0 flex-1 basis-[min(7rem,112px)]">
          <p className="text-body font-bold wrap-anywhere">{title}</p>
          <p className="text-label wrap-anywhere text-muted">{caption}</p>
          <time className="block text-label text-muted" dateTime={entry.undoUntil}>
            {timeLeft}
          </time>
        </div>
        <FocusKeepingButton
          ref={restoreButton}
          className={`${accentSecondaryButton} ms-auto`}
          aria-label={`Restore ${isBatch ? batchLabel : title}`}
          aria-haspopup={isBatch ? 'dialog' : undefined}
          unavailable={disabled}
          aria-busy={saving}
          onClick={() => (isBatch ? setChoosing(true) : restoreSingle())}
        >
          {saving ? 'Restoring…' : 'Restore'}
        </FocusKeepingButton>
      </div>
      {isBatch && choosing && (
        <RecoveryBatchSelection
          entry={entry}
          batchLabel={batchLabel}
          timeLeft={timeLeft}
          username={username}
          disabled={disabled}
          saving={saving}
          onRestore={restoreChosen}
          onClose={stopChoosing}
        />
      )}
    </li>
  );
}
