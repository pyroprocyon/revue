import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import {
  LibraryFailure,
  savedReviewerTarget,
  type LibraryGateway,
  type LibraryPage,
  type SavedReviewerTarget,
  type SavedSet,
} from '../application/library';
import { useLibraryGateway } from './LibraryProvider';
import { libraryKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { useStillMounted } from '../../../shared/ui/useStillMounted';
export type RemoveState =
  'idle' | 'confirming' | 'removing' | 'unknown' | 'expired-form' | 'changed' | 'outdated' | 'signed-out';
type Props = { set: SavedSet; username: string; onRemoved: (title: string, restoreFocus: boolean) => void };

async function removeAndReadMembership(gateway: LibraryGateway, username: string, target: SavedReviewerTarget) {
  try {
    await gateway.applyAction('REMOVE', [target]);
  } catch (error) {
    if (!(error instanceof LibraryFailure) || error.reason !== 'selection-changed') throw error;
  }
  const memberships = await gateway.actionTargets(username, [target.id]);
  return memberships.length > 0;
}

export function useRemoveSetAction({ set, username, onRemoved }: Readonly<Props>) {
  const gateway = useLibraryGateway();
  const client = useQueryClient();
  const [state, setState] = useState<RemoveState>('idle');
  const [confirmedSet, setConfirmedSet] = useState<SavedSet | null>(null);
  const stillViewingReviewer = useStillMounted();
  const busy = useRef(false);
  const restoreFocus = useRef(false);
  const titleId = useId();
  const warningId = useId();

  function focusResult(element: HTMLButtonElement | null, revealPrompt = false) {
    if (!element || !restoreFocus.current) return;
    restoreFocus.current = false;
    if (document.activeElement === document.body) element.focus({ preventScroll: revealPrompt });
    if (revealPrompt) element.closest('section')?.scrollIntoView?.({ block: 'center', behavior: 'instant' });
  }

  function focusWhileRemoving(element: HTMLButtonElement | null) {
    if (restoreFocus.current && document.activeElement === document.body) element?.focus({ preventScroll: true });
  }

  async function remove(button: HTMLButtonElement) {
    if (busy.current || !confirmedSet) return;
    busy.current = true;
    restoreFocus.current = document.activeElement === button;
    setState('removing');
    try {
      const target = savedReviewerTarget(confirmedSet);
      const saved = await removeAndReadMembership(gateway, username, target);
      if (saved) {
        void client.invalidateQueries({ queryKey: libraryKeys.detail(username, target.id) });
        void client.invalidateQueries({ queryKey: libraryKeys.listsOf(username) });
        setState('changed');
        return;
      }
      // Apply confirmed removal before reloading, so a slow read cannot hold the action open.
      const lists = { queryKey: libraryKeys.listsOf(username) };
      const detail = { queryKey: libraryKeys.detail(username, target.id) };
      const savedKeys = { queryKey: libraryKeys.savedKeys(username) };
      await Promise.all([client.cancelQueries(lists), client.cancelQueries(detail), client.cancelQueries(savedKeys)]);
      client.setQueryData<string[]>(savedKeys.queryKey, (keys) => keys?.filter((key) => key !== confirmedSet.setKey));
      void client.invalidateQueries(savedKeys);
      const group = target.reviewsPaused ? 'paused' : 'active';
      client.setQueriesData<LibraryPage>(
        lists,
        (page) =>
          page && {
            ...page,
            items: page.items.filter((item) => item.id !== target.id || item.savedAt !== target.savedAt),
            counts: page.counts && { ...page.counts, [group]: Math.max(0, page.counts[group] - 1) },
          },
      );
      client.removeQueries(detail);
      client.removeQueries({ queryKey: libraryKeys.cardPages(username, target.id) });
      void client.invalidateQueries(lists);
      void client.resetQueries({ queryKey: libraryKeys.membership(target.id) });
      // Saved sets decide Today's cards, so its cached summary is now out of date.
      client.removeQueries({ queryKey: reviewKeys.all });
      if (stillViewingReviewer.current) onRemoved(confirmedSet.title, restoreFocus.current);
    } catch (error) {
      if (error instanceof LibraryFailure && error.reason === 'signed-out') {
        client.clear();
        setState('signed-out');
      } else if (error instanceof LibraryFailure && error.reason === 'expired-form') setState('expired-form');
      else if (error instanceof LibraryFailure && error.reason === 'outdated') setState('outdated');
      else setState('unknown');
    } finally {
      busy.current = false;
    }
  }

  function changeConfirmation(next: 'idle' | 'confirming') {
    restoreFocus.current = true;
    setConfirmedSet(next === 'confirming' ? set : null);
    setState(next);
  }
  return { state, confirmedSet, changeConfirmation, titleId, warningId, focusResult, focusWhileRemoving, remove };
}
