import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, useSyncExternalStore } from 'react';
import { LibraryFailure, sharedSetId } from '../application/library';
import { useLibraryGateway } from './LibraryProvider';
import { libraryKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { forgetCsrfToken } from '../../../shared/http/sameOriginRequest';
import { publicSessionKey, usePublicSession } from '../../../shared/navigation/publicSession';
import { onSessionChange, sessionRevision, sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { shouldWaitForSession } from '../../../shared/navigation/signedInHint';

type SaveState = 'idle' | 'saving' | 'unknown' | 'expired-form' | 'unavailable' | 'saved-set-limit';

type ReviewerSaveStatus =
  Exclude<SaveState, 'idle'> | 'signed-out' | 'sign-in-to-save' | 'checking' | 'check-failed' | 'saved' | 'not-saved';

export type ReviewerSave = {
  id: string;
  status: ReviewerSaveStatus;
  rechecking: boolean;
  save: () => Promise<void>;
  checkAgain: () => void;
};

/** Use it as a key, so a save that began under one account never shows its result under another. */
export function useSessionSnapshot() {
  return useSyncExternalStore(subscribeToSessionChanges, sessionSnapshot);
}

function subscribeToSessionChanges(notify: () => void) {
  return onSessionChange(notify, notify);
}

/** Asks the server only when the visitor is or may be signed in. */
export function useSaveReviewer(shareCode: string, session: string): ReviewerSave {
  const id = sharedSetId(shareCode);
  const gateway = useLibraryGateway();
  const queryClient = useQueryClient();
  const publicSession = usePublicSession();
  // A failed session check also reads as signed out, but it leaves no answer here.
  const confirmedSignedOut = queryClient.getQueryData(publicSessionKey) === false;
  const maybeSignedIn = publicSession === 'signed-in' || (!confirmedSignedOut && shouldWaitForSession());
  const queryKey = [...libraryKeys.membership(id), { session }] as const;
  const membership = useQuery({
    queryKey,
    queryFn: async () => {
      const saved = await gateway.membership(id);
      if (saved === null) await recordSignedOut();
      return saved;
    },
    enabled: maybeSignedIn,
    retry: false,
    staleTime: 0,
  });
  const [state, setState] = useState<SaveState>('idle');
  const [learnerAsked, setLearnerAsked] = useState(false);

  async function recordSignedOut() {
    if (sessionSnapshot() !== session) return;
    await queryClient.cancelQueries({ queryKey: publicSessionKey, exact: true });
    if (sessionSnapshot() !== session) return;
    forgetCsrfToken();
    queryClient.setQueryData(publicSessionKey, false);
  }

  async function save() {
    if (state === 'saving') return;
    setLearnerAsked(true);
    setState('saving');
    try {
      await gateway.save(id);
      // Re-read with the current cookie: another tab may have changed accounts during the POST.
      await queryClient.invalidateQueries({ queryKey });
      void queryClient.invalidateQueries({ queryKey: libraryKeys.lists });
      void queryClient.invalidateQueries({ queryKey: libraryKeys.savedKeyLists });
      // Saved sets decide Today's cards, so its cached summary is now out of date.
      queryClient.removeQueries({ queryKey: reviewKeys.all });
      setState('idle');
    } catch (error) {
      if (error instanceof LibraryFailure && error.reason === 'signed-out') {
        if (sessionSnapshot() !== session) return;
        queryClient.removeQueries({ queryKey: libraryKeys.lists });
        queryClient.removeQueries({ queryKey: libraryKeys.savedKeyLists });
        await queryClient.cancelQueries({ queryKey });
        await recordSignedOut();
        queryClient.setQueryData(queryKey, null);
        setState('idle');
      } else if (
        error instanceof LibraryFailure &&
        (error.reason === 'unavailable' || error.reason === 'expired-form' || error.reason === 'saved-set-limit')
      ) {
        setState(error.reason);
      } else setState('unknown');
    }
  }

  function checkAgain() {
    setLearnerAsked(true);
    void membership.refetch();
  }

  function reviewerSaveStatus(): ReviewerSaveStatus {
    if (state !== 'idle') return state;
    if (!maybeSignedIn || membership.data === null) return learnerAsked ? 'sign-in-to-save' : 'signed-out';
    const hasConfirmedAnswer = sessionRevision() !== undefined && membership.data !== undefined;
    const firstCheck = membership.isFetching && !membership.isFetchedAfterMount && !hasConfirmedAnswer;
    if (membership.isPending || firstCheck) return 'checking';
    if (membership.isError) return 'check-failed';
    return membership.data ? 'saved' : 'not-saved';
  }

  return {
    id,
    status: reviewerSaveStatus(),
    rechecking: membership.isFetching,
    save,
    checkAgain,
  };
}
