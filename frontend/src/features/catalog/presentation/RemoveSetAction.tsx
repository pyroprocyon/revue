import { useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { useLocation } from 'react-router';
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
import { LIBRARY_PATH } from '../../../shared/navigation/paths';
import { reloadPage } from '../../../shared/navigation/pageLoads';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { useStillMounted } from '../../../shared/ui/useStillMounted';
import {
  destructiveGlassOutlineButton,
  destructiveOutlineButton,
  inlineConfirmationButton,
  neutralGlassOutlineButton,
  secondaryButton,
} from '../../../shared/ui/buttonStyles';

type RemoveState =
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
  return { state, confirmedSet, changeConfirmation, titleId, warningId, focusResult, remove };
}

export function RemoveSetAction({
  set,
  action,
}: Readonly<{ set: SavedSet; action: ReturnType<typeof useRemoveSetAction> }>) {
  const { state, confirmedSet, changeConfirmation, titleId, warningId, focusResult, remove } = action;

  const { search } = useLocation();
  if (state === 'signed-out') return <SessionExpiredRedirect returnTo={LIBRARY_PATH + search} />;
  if (state === 'removing')
    return (
      <button
        type="button"
        className={`${destructiveOutlineButton} w-full disabled:cursor-wait disabled:border-line disabled:text-muted`}
        disabled
      >
        Removing…
      </button>
    );
  if (state === 'confirming' && confirmedSet)
    return (
      <section aria-labelledby={titleId}>
        <InlineConfirmationHeading
          titleId={titleId}
          descriptionId={warningId}
          title="Remove from Library?"
          descriptionClassName="mt-1 max-w-[46ch] text-support"
        >
          {confirmedSet.retired && 'This reviewer is no longer offered. '}
          {!confirmedSet.retired && !confirmedSet.saveAllowed && 'This reviewer is for practice only. '}
          Your progress is kept.{' '}
          {confirmedSet.retired || !confirmedSet.saveAllowed
            ? 'If you remove it, you won’t be able to save it again.'
            : 'You can save this reviewer again from its page.'}
        </InlineConfirmationHeading>
        <InlineConfirmationActions className="mt-3">
          <button
            type="button"
            ref={(element) => focusResult(element, true)}
            className={`${neutralGlassOutlineButton} ${inlineConfirmationButton}`}
            aria-describedby={warningId}
            onClick={() => changeConfirmation('idle')}
          >
            Keep
          </button>
          <button
            type="button"
            className={`${destructiveGlassOutlineButton} ${inlineConfirmationButton}`}
            aria-describedby={warningId}
            onClick={(event) => void remove(event.currentTarget)}
          >
            <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
            Remove
          </button>
        </InlineConfirmationActions>
      </section>
    );
  if (state !== 'idle') {
    const defaultLabel = state === 'outdated' ? 'Reload Revue' : 'Try removing again';
    return (
      <div className="basis-full">
        <p role="alert">
          <InlineWarning>{removalError(state)}</InlineWarning>
        </p>
        <button
          type="button"
          ref={focusResult}
          className={`${secondaryButton} mt-3`}
          onClick={(event) => {
            if (state === 'outdated') reloadPage();
            else if (state === 'changed') changeConfirmation('idle');
            else void remove(event.currentTarget);
          }}
        >
          {state === 'changed' ? 'Back to reviewer' : defaultLabel}
        </button>
      </div>
    );
  }
  return (
    <button
      type="button"
      ref={focusResult}
      className={`${destructiveOutlineButton} w-full`}
      aria-label={`Remove from Library: ${set.title}`}
      onClick={() => changeConfirmation('confirming')}
    >
      <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
      Remove
    </button>
  );
}

function removalError(state: Exclude<RemoveState, 'idle' | 'removing' | 'signed-out'>) {
  if (state === 'expired-form') return 'Your form expired. Please try again.';
  if (state === 'changed') return 'This reviewer changed in another tab. Check its details before removing it.';
  if (state === 'outdated') return 'Revue changed while this page was open. Reload to check this reviewer.';
  return 'We couldn’t confirm removal. Please try again. Your progress is kept.';
}
