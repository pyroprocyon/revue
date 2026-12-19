import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { toast, type ToastMessage } from '../../../shared/ui/toast';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useLocation, useNavigate } from 'react-router';
import {
  DELETION_TOAST_MS,
  DeckFailure,
  type DeckActionTarget,
  type DeckDeletion,
  type DeckGateway,
  type DeckList,
} from '../application/decks';
import { useDeckGateway } from './DeckProvider';
import { refreshDeckQueries, refreshDeckStudyQueries } from './useDecks';

import { readUndoHint, writeUndoHint } from './deckUndoHint';
import { applyRestoration, deckRestorationTitle } from './deckRestoration';

const recoveryDelays = [750, 2_000, 6_000, 12_000, 20_000];

function rememberUndoWindow(session: string, expiresAt: number, resolvedRequest?: string) {
  const hint = readUndoHint(session);
  if (resolvedRequest) delete hint.pending[resolvedRequest];
  writeUndoHint({ ...hint, expiresAt: Math.max(hint.expiresAt, Math.min(expiresAt, Date.now() + 90_000)) });
}

function rememberDismissedUndo(session: string, requestId: string, until: number) {
  const hint = readUndoHint(session);
  const now = Date.now();
  const dismissed = Object.fromEntries(Object.entries(hint.dismissed ?? {}).filter(([, expiresAt]) => expiresAt > now));
  dismissed[requestId] = until;
  writeUndoHint({ ...hint, dismissed });
}

export async function requestDeckDeletion(
  gateway: DeckGateway,
  username: string,
  targets: DeckActionTarget[],
  requestId: string,
  session: string,
) {
  const hint = readUndoHint(session);
  hint.pending[requestId] = Date.now() + 90_000;
  writeUndoHint(hint);
  try {
    return await gateway.deleteConfirmed(username, targets, requestId);
  } catch (error) {
    if (session === sessionSnapshot() && error instanceof DeckFailure && error.reason !== 'unknown') {
      rememberUndoWindow(session, 0, requestId);
    }
    throw error;
  }
}

export function recordDeckDeletion(client: QueryClient, username: string, deletion: DeckDeletion, session: string) {
  return recordDeckDeletions(client, username, [deletion], session);
}

async function recordDeckDeletions(client: QueryClient, username: string, deletions: DeckDeletion[], session: string) {
  if (sessionSnapshot() !== session) return;
  for (const deletion of deletions) {
    rememberUndoWindow(session, deletion.restored ? 0 : deletion.studyRefreshAt, deletion.requestId);
  }
  const hiddenDeletions = deletions.filter(({ restored }) => !restored);
  if (!hiddenDeletions.length) return;
  const hiddenIds = new Set(hiddenDeletions.flatMap(({ deckIds }) => deckIds));
  const requestIds = new Set(hiddenDeletions.map(({ requestId }) => requestId));
  const queryKey = deckKeys.list(username);
  void client.invalidateQueries({ queryKey: deckKeys.recentlyDeleted(username) });
  const pages = Array.from(hiddenIds, (id) => ({ queryKey: deckKeys.cardPages(username, id) }));
  await Promise.all([client.cancelQueries({ queryKey }), ...pages.map((page) => client.cancelQueries(page))]);
  if (sessionSnapshot() !== session) return;
  pages.forEach((page) => client.removeQueries(page));
  const now = Date.now();
  client.setQueryData<DeckList>(queryKey, (previous) => ({
    items: previous?.items?.filter((deck) => !hiddenIds.has(deck.id)),
    undoableDeletions: [
      ...(previous?.undoableDeletions ?? []).filter(
        (item) => !requestIds.has(item.requestId) && item.studyRefreshAt > now,
      ),
      ...hiddenDeletions
        .filter(({ studyRefreshAt }) => studyRefreshAt >= now)
        .map((item) => ({ ...item, toastExpiresAt: Math.min(item.expiresAt, now + DELETION_TOAST_MS) })),
    ],
  }));
}

export async function checkDeckDeletion(
  client: QueryClient,
  gateway: ReturnType<typeof useDeckGateway>,
  username: string,
) {
  const queryKey = deckKeys.list(username);
  await client.cancelQueries({ queryKey });
  return client.query({
    queryKey,
    queryFn: ({ signal }) => gateway.list(username, signal),
    staleTime: 0,
    retry: false,
    networkMode: 'always',
  });
}

export function DeckUndoNotices({ username }: Readonly<{ username: string }>) {
  const gateway = useDeckGateway();
  const client = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();
  const paused = useContext(InteractionPausedContext);
  const { data } = useQuery({
    queryKey: deckKeys.list(username),
    queryFn: ({ signal }) => gateway.list(username, signal),
    enabled: false,
  });

  useEffect(() => {
    if (paused) return;
    const session = sessionSnapshot();
    const hint = readUndoHint(session);
    const queryKey = deckKeys.list(username);
    const hasPendingWrite = Object.keys(hint.pending).length > 0;
    const hasList = client.getQueryData<DeckList>(queryKey)?.items !== undefined;
    if (!hasPendingWrite && (hasList || hint.expiresAt <= Date.now())) return;
    const listQuery = {
      queryKey,
      queryFn: ({ signal }: { signal: AbortSignal }) => gateway.list(username, signal),
      retry: false,
      staleTime: 0,
    };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let cancelled = false;
    let checking = false;
    let warning: ReturnType<typeof toast.show> | undefined;
    let checkedExpired: [string, number][] = [];
    const isCurrent = () => !cancelled && sessionSnapshot() === session;

    function forgetCheckedRequests() {
      if (!isCurrent() || checkedExpired.length === 0) return;
      const latest = readUndoHint(session);
      for (const [requestId, until] of checkedExpired) {
        if (latest.pending[requestId] === until) delete latest.pending[requestId];
      }
      writeUndoHint(latest);
    }

    function offerCheck(pendingWrite: boolean, expiresAt: number) {
      const message: ToastMessage = {
        tone: 'warning',
        title: pendingWrite ? 'Couldn’t confirm the deck deletion.' : 'Couldn’t check for deleted decks.',
        detail: pendingWrite ? 'Check your Library again before retrying the deletion.' : undefined,
        deadlineAt: pendingWrite ? undefined : expiresAt,
        action: { label: 'Check again', run: () => recover() },
        keepVisible: true,
        onUserDismiss: forgetCheckedRequests,
      };
      if (warning) warning.update(message);
      else warning = toast.show(message);
    }

    function continueRecovery(attempt: number | undefined, lookupFailed: boolean) {
      if (!isCurrent()) return;
      const latest = readUndoHint(session);
      const pending = Object.values(latest.pending);
      const now = Date.now();
      const waitingForReceipt = lookupFailed && latest.expiresAt > now;
      if (pending.length === 0 && !waitingForReceipt) {
        warning?.dismiss();
        warning = undefined;
        return;
      }
      const delay = attempt === undefined ? undefined : recoveryDelays[attempt];
      if (attempt !== undefined && delay !== undefined) {
        const retryAt = now + delay;
        if (pending.some((until) => until > retryAt) || (waitingForReceipt && latest.expiresAt > retryAt)) {
          timer = setTimeout(() => void recover(attempt + 1), delay);
          return;
        }
      }
      offerCheck(pending.length > 0, latest.expiresAt);
    }

    async function confirmOlderDeletions(candidates: [string, number][]) {
      const pending = readUndoHint(session).pending;
      const older = candidates.filter(([requestId, until]) => pending[requestId] === until);
      if (!older.length) return;
      const deleted = await client.query({
        queryKey: deckKeys.recentlyDeleted(username),
        queryFn: ({ signal }) => gateway.recentlyDeleted(username, signal),
        staleTime: 0,
        retry: false,
        networkMode: 'always',
      });
      if (!isCurrent()) return;
      checkedExpired = older;
      const found = new Set(deleted.decks.map(({ requestId }) => requestId));
      const confirmed = older.filter(([requestId]) => found.has(requestId));
      if (!confirmed.length) return;
      confirmed.forEach(([requestId]) => rememberUndoWindow(session, 0, requestId));
      toast.show({
        tone: 'success',
        title: 'Deck deletion confirmed.',
        detail: 'Restore decks from Recently deleted.',
      });
    }

    async function recover(attempt?: number) {
      if (!isCurrent() || checking) return;
      checking = true;
      if (attempt === undefined) {
        checkedExpired = [];
        warning?.update({
          tone: 'pending',
          title: 'Checking for deleted decks…',
          keepVisible: true,
          onUserDismiss: forgetCheckedRequests,
        });
      }
      const startedAt = Date.now();
      const requested = readUndoHint(session).pending;
      let lookupFailed = false;
      try {
        const result = await client.query(listQuery);
        if (!isCurrent()) return;
        const pending = readUndoHint(session).pending;
        const recovered = result.undoableDeletions.filter((deletion) => pending[deletion.requestId] !== undefined);
        if (recovered.length) await recordDeckDeletions(client, username, recovered, session);
        if (attempt === undefined && isCurrent()) {
          const older = Object.entries(requested).filter(([, until]) => until <= startedAt);
          await confirmOlderDeletions(older);
        }
        if (!isCurrent()) return;
        if (recovered.length || attempt === undefined) await refreshDeckQueries(client, username, 'none');
      } catch {
        lookupFailed = true;
      } finally {
        checking = false;
      }
      continueRecovery(attempt, lookupFailed);
    }

    const needsManualCheck = hasPendingWrite && !Object.values(hint.pending).some((until) => until > Date.now());
    if (needsManualCheck) offerCheck(true, hint.expiresAt);
    if (!needsManualCheck || hint.expiresAt > Date.now()) void recover(0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      warning?.dismiss();
    };
  }, [client, gateway, location.key, paused, username]);

  useRefreshWhenDeletionEnds(client, gateway, username, data?.undoableDeletions);

  const [feedback, setFeedback] = useState<{ title: string; tone?: 'success' | 'warning' } | null>(null);
  const undoFailed = feedback?.tone === 'warning';
  const onRecentlyDeleted = location.pathname === RECENTLY_DELETED_PATH;
  if (undoFailed && onRecentlyDeleted) setFeedback(null);
  useToastFeedback(feedback?.tone ?? 'success', feedback?.title ?? null, {
    detail: undoFailed ? 'Check Recently deleted.' : undefined,
    keepVisible: true,
    action: undoFailed ? { label: 'Open', run: () => void navigate(RECENTLY_DELETED_PATH) } : undefined,
  });
  if (onRecentlyDeleted) return null;
  return data?.undoableDeletions.map((deletion) => (
    <DeckUndoNotice key={deletion.requestId} username={username} deletion={deletion} onRestored={setFeedback} />
  ));
}

function useRefreshWhenDeletionEnds(
  client: QueryClient,
  gateway: DeckGateway,
  username: string,
  pending?: DeckDeletion[],
) {
  const refreshed = useRef(new Map<string, 'expired' | 'restored'>());
  useEffect(() => {
    const receipts = pending ?? [];
    const current = new Set(receipts.map(({ requestId }) => requestId));
    for (const id of refreshed.current.keys()) {
      if (!current.has(id)) refreshed.current.delete(id);
    }
    if (!receipts.length) return;

    const session = sessionSnapshot();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let checkingList = false;

    function refreshStudy(checked: DeckDeletion[], visibleDeckIds?: Set<string>, stillPending?: Set<string>) {
      let changed = false;
      for (const { requestId, deckIds } of checked) {
        const restored = deckIds.some((id) => visibleDeckIds?.has(id));
        if (stillPending?.has(requestId)) {
          changed ||= restored;
          continue;
        }
        const outcome = restored ? 'restored' : 'expired';
        const previous = refreshed.current.get(requestId);
        if (previous === outcome || previous === 'restored') continue;
        // An Undo accepted just before the deadline can commit after the expiry read.
        refreshed.current.set(requestId, outcome);
        changed = true;
      }
      if (changed) void refreshDeckStudyQueries(client, username);
    }

    function refreshExpired() {
      clearTimeout(timer);
      if (sessionSnapshot() !== session || document.visibilityState === 'hidden') return;
      const now = Date.now();
      let nextDeadline = Infinity;
      const expired = [];
      for (const deletion of receipts) {
        if (refreshed.current.has(deletion.requestId)) continue;
        if (deletion.studyRefreshAt <= now) {
          expired.push(deletion);
        } else {
          nextDeadline = Math.min(nextDeadline, deletion.studyRefreshAt);
        }
      }
      refreshStudy(expired);
      if (Number.isFinite(nextDeadline)) timer = setTimeout(refreshExpired, nextDeadline - now);
    }

    async function checkDeletions() {
      if (checkingList) return;
      checkingList = true;
      try {
        const fresh = await client.query({
          queryKey: deckKeys.list(username),
          queryFn: ({ signal }) => gateway.list(username, signal),
          staleTime: 0,
          retry: false,
        });
        if (sessionSnapshot() !== session) return;
        const stillPending = new Set(fresh.undoableDeletions.map(({ requestId }) => requestId));
        const visibleDeckIds = new Set(fresh.items?.map(({ id }) => id));
        refreshStudy(receipts, visibleDeckIds, stillPending);
      } catch {
        // A later return or the expiry timer can refresh the study data.
      } finally {
        checkingList = false;
      }
    }

    function onReturn() {
      if (sessionSnapshot() !== session || document.visibilityState === 'hidden') return;
      refreshExpired();
      void checkDeletions();
    }

    refreshExpired();
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [client, gateway, pending, username]);
}

function deckDeletionDetails({ deckIds, firstTitle }: DeckDeletion) {
  const count = deckIds.length;
  const label = count === 1 ? 'Deck' : `${count} decks`;
  const detail = count > 1 && firstTitle ? `${firstTitle} and ${count - 1} more` : (firstTitle ?? undefined);
  return { label, detail };
}

function DeckUndoNotice({
  username,
  deletion,
  onRestored,
}: Readonly<{
  username: string;
  deletion: DeckDeletion;
  onRestored: (message: { title: string; tone?: 'success' | 'warning' } | null) => void;
}>) {
  const gateway = useDeckGateway();
  const client = useQueryClient();
  const { requestId } = deletion;
  const currentReceipt = useRef(deletion);
  const refreshReceipt = useRef<((receipt: DeckDeletion) => void) | null>(null);

  useLayoutEffect(() => {
    const previous = currentReceipt.current;
    currentReceipt.current = deletion;
    if (previous.deckIds.length !== deletion.deckIds.length || previous.firstTitle !== deletion.firstTitle) {
      refreshReceipt.current?.(deletion);
    }
  }, [deletion]);

  useEffect(() => {
    const { expiresAt, studyRefreshAt, toastExpiresAt } = currentReceipt.current;
    const session = sessionSnapshot();
    const now = Date.now();
    let deadline = Math.min(studyRefreshAt, toastExpiresAt);
    if (deadline <= now || (readUndoHint(session).dismissed?.[requestId] ?? 0) > now) return;
    let mounted = true;
    let saving = false;
    let unconfirmed = false;
    const { label, detail } = deckDeletionDetails(currentReceipt.current);
    const undoAction = { label: 'Undo', run: undo, prominent: true };
    rememberUndoWindow(session, deadline);
    const message: ToastMessage = {
      tone: 'success',
      title: `${label} deleted.`,
      detail,
      deadlineAt: deadline,
      keepVisible: true,
      action: undoAction,
      onUserDismiss() {
        if (sessionSnapshot() === session) rememberDismissedUndo(session, requestId, studyRefreshAt);
      },
    };
    const notice = toast.show(message);
    refreshReceipt.current = updateReceipt;
    // The send-time estimate may expire before the server's window when delivery was slow.
    const timer = expiresAt < deadline ? setTimeout(() => void checkDeadline(), expiresAt - Date.now()) : undefined;

    async function checkDeadline() {
      if (saving || unconfirmed || sessionSnapshot() !== session) return;
      try {
        const fresh = await client.query({
          queryKey: deckKeys.list(username),
          queryFn: ({ signal }) => gateway.list(username, signal),
          staleTime: 0,
          retry: false,
        });
        if (!mounted || sessionSnapshot() !== session) return;
        const receipt = fresh.undoableDeletions.find((item) => item.requestId === requestId);
        if (!receipt) {
          await refreshDeckStudyQueries(client, username);
          return;
        }
        updateReceipt(receipt);
      } catch {
        // A failed read leaves the response-time bound in place. The server decides whether Undo can still run.
      }
    }

    function updateReceipt(receipt: DeckDeletion) {
      deadline = Math.min(deadline, receipt.studyRefreshAt, receipt.toastExpiresAt);
      if (saving || unconfirmed) return;
      const { label, detail } = deckDeletionDetails(receipt);
      notice.update({ ...message, title: `${label} deleted.`, detail, deadlineAt: deadline });
    }

    async function undo() {
      if (saving || sessionSnapshot() !== session) return;
      saving = true;
      const receipt = currentReceipt.current;
      const { deckIds } = receipt;
      const focused = Boolean(document.activeElement?.closest('.toast-viewport'));
      onRestored(null);
      notice.update({
        tone: 'pending',
        title: deckIds.length === 1 ? 'Restoring deck…' : 'Restoring decks…',
        detail: deckDeletionDetails(receipt).detail,
        onUserDismiss: message.onUserDismiss,
      });
      try {
        const items = await gateway.undoDeletion(username, requestId);
        if (sessionSnapshot() !== session) return;
        await applyRestoration(client, username, requestId, items, session);
        if (sessionSnapshot() !== session) return;
        const pendingIds = new Set(deckIds);
        const restoredCount = items.filter(({ id }) => pendingIds.has(id)).length;
        onRestored({ title: restoredCount ? deckRestorationTitle(restoredCount) : 'Undo already completed.' });
        if (focused) {
          // The query client also shows the updated list from a zero-delay timer, so this one runs after the deck is back.
          setTimeout(() => {
            if (sessionSnapshot() === session) focusRestoredDeck(deckIds);
          });
        }
      } catch (error) {
        if (!mounted || sessionSnapshot() !== session) return;
        await showUndoFailure(error, receipt);
      } finally {
        saving = false;
      }
    }

    async function showUndoFailure(error: unknown, receipt: DeckDeletion) {
      switch (error instanceof DeckFailure ? error.reason : undefined) {
        case 'undo-expired':
          showFinalFailure('The Undo window has ended.');
          break;
        case 'signed-out':
          notice.dismiss();
          break;
        case 'unknown':
          await reconcileUndo(receipt);
          break;
        default:
          if (Date.now() < deadline) {
            notice.update({
              ...message,
              detail: deckDeletionDetails(currentReceipt.current).detail,
              deadlineAt: deadline,
              tone: 'warning',
              title: 'Couldn’t confirm Undo. Try again.',
            });
          } else {
            showFinalFailure('Couldn’t confirm Undo.');
          }
      }
    }

    function showFinalFailure(title: string) {
      notice.dismiss();
      onRestored({ tone: 'warning', title });
    }

    async function reconcileUndo(receipt: DeckDeletion) {
      try {
        const fresh = await checkDeckDeletion(client, gateway, username);
        if (sessionSnapshot() !== session) return;
        if (receipt.deckIds.every((id) => fresh.items?.some((deck) => deck.id === id))) {
          onRestored({ title: deckRestorationTitle(receipt.deckIds.length) });
          await refreshDeckQueries(client, username);
          return;
        }
        if (!fresh.undoableDeletions.some((item) => item.requestId === requestId)) {
          onRestored({ tone: 'warning', title: 'Couldn’t confirm Undo.' });
          return;
        }
      } catch {
        if (sessionSnapshot() !== session) return;
      }
      if (!mounted) return;
      unconfirmed = true;
      notice.update({
        ...message,
        detail: deckDeletionDetails(currentReceipt.current).detail,
        deadlineAt: undefined,
        tone: 'warning',
        title: 'Couldn’t confirm Undo.',
        action: { ...undoAction, label: 'Check Undo' },
      });
    }

    return () => {
      mounted = false;
      refreshReceipt.current = null;
      clearTimeout(timer);
      notice.dismiss();
    };
  }, [client, gateway, onRestored, requestId, username]);

  return null;
}

function focusRestoredDeck(deckIds: readonly string[]) {
  const active = document.activeElement;
  // A closing notification sends focus to the page heading.
  if (active !== document.body && !active?.closest('.toast-viewport, main h1')) return;
  const restored = Array.from(document.querySelectorAll<HTMLElement>('.library-page [data-library-deck]')).find(
    (link) => deckIds.includes(link.dataset.libraryDeck ?? '') && link.getClientRects().length > 0,
  );
  restored?.focus();
}
