import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useEffectEvent, useRef } from 'react';
import { useNavigate } from 'react-router';
import { DeckFailure, type Deck, type DeckFailureReason } from '../../catalog/application/decks';
import type { PublicContentReader } from '../../catalog/application/publicContent';
import { publicContentKeys } from '../../catalog/application/publicContentQueries';
import type { SharedDeck } from '../../catalog/application/sharedDeck';
import { deckKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { saveDeckAfterSignIn, takeDeckToSave } from '../../../shared/funnel/linkSource';
import { forgetCsrfToken } from '../../../shared/http/sameOriginRequest';
import { deckPath, setSharePath, signInPath } from '../../../shared/navigation/paths';
import { publicSessionKey, usePublicSession } from '../../../shared/navigation/publicSession';
import { reservedCapacityMessage } from '../../../shared/ui/reservedCapacityMessage';
import { savedCopyState } from '../../../shared/navigation/routeState';

/** Whose deck this is to the visitor. `unsaved` is a classmate's deck that a signed-in student can save. */
export type DeckOwnership =
  { kind: 'checking' } | { kind: 'guest' } | { kind: 'unsaved' } | { kind: 'own' | 'copied'; deckId: string };

export type DeckCopy = {
  ownership: DeckOwnership;
  saving: boolean;
  problem: string | null;
  save: () => void;
};

type DeckCopyOptions = Readonly<{
  code: string;
  deck: SharedDeck | null | undefined;
  readVisit: PublicContentReader['sharedDeckVisit'];
  saveCopy: (code: string) => Promise<Deck>;
  /** The trial is left behind, so Back from the saved deck opens the cover instead of the first card. */
  leavesTrial: boolean;
}>;

export function useDeckCopy({ code, deck, readVisit, saveCopy, leavesTrial }: DeckCopyOptions): DeckCopy {
  const client = useQueryClient();
  const navigate = useNavigate();
  const visitKey = [...publicContentKeys.sharedDeck(code), 'visit'];
  const ownership = useOwnership(visitKey, () => readVisit(code));
  const save = useMutation({
    mutationFn: () => saveCopy(code),
    networkMode: 'always',
    onSuccess: () => {
      client.removeQueries({ queryKey: deckKeys.all });
      client.removeQueries({ queryKey: reviewKeys.all });
      void client.invalidateQueries({ queryKey: visitKey });
    },
  });

  function run() {
    save.mutate(undefined, {
      onSuccess: ({ id, cardCount }) =>
        void navigate(deckPath(id), {
          replace: leavesTrial,
          state: savedCopyState({ cardCount, test: deck?.nextTest ?? null }),
        }),
      onError: (error) => {
        if (failureReason(error) === 'signed-out') void signInFirst();
      },
    });
  }

  async function signInFirst() {
    await client.cancelQueries({ queryKey: publicSessionKey, exact: true });
    forgetCsrfToken();
    client.setQueryData(publicSessionKey, false);
    saveDeckAfterSignIn(code);
    void navigate(signInPath(setSharePath(code)));
  }

  const canSave = Boolean(deck);
  const finishEarlierPress = useEffectEvent(() => {
    if (takeDeckToSave() !== code) return;
    if (ownership.kind === 'unsaved') run();
    if ('deckId' in ownership) void navigate(deckPath(ownership.deckId), { replace: leavesTrial });
  });
  const settled = canSave && ownership.kind !== 'checking';
  const pressChecked = useRef(false);
  useEffect(() => {
    if (!settled || pressChecked.current) return;
    pressChecked.current = true;
    finishEarlierPress();
  }, [settled]);

  return {
    ownership,
    saving: save.isPending || save.isSuccess,
    problem: save.isError ? copyProblem(save.error) : null,
    save: run,
  };
}

function useOwnership(
  queryKey: readonly unknown[],
  queryFn: () => ReturnType<DeckCopyOptions['readVisit']>,
): DeckOwnership {
  const session = usePublicSession();
  const visit = useQuery({ queryKey, queryFn, enabled: session === 'signed-in', retry: 1 });
  if (session === 'signed-out') return { kind: 'guest' };
  if (session === 'checking' || visit.isPending) return { kind: 'checking' };
  const { deckId, copyId } = visit.data ?? {};
  if (deckId) return { kind: 'own', deckId };
  return copyId ? { kind: 'copied', deckId: copyId } : { kind: 'unsaved' };
}

function failureReason(error: Error): DeckFailureReason {
  return error instanceof DeckFailure ? error.reason : 'unknown';
}

const NO_ROOM = 'Your Library is too full for this deck. Deleted cards make room after 24 hours.';
const PROBLEM_TEXT: Partial<Record<DeckFailureReason, string>> = {
  'signed-out': 'Sign in to save this deck.',
  'expired-form': 'Your sign-in changed, so nothing was saved. Try again.',
  'not-found': 'This link was turned off, so the deck can’t be saved.',
  'deck-limit': 'You’ve reached your deck limit. A deleted deck makes room after 24 hours.',
  'card-limit': NO_ROOM,
  'text-limit': NO_ROOM,
  outdated: 'Revue was updated. Reload this page, then save again.',
};

function copyProblem(error: Error) {
  const reservedSeconds = error instanceof DeckFailure ? error.retryAfterSeconds : undefined;
  return (
    reservedCapacityMessage(reservedSeconds) ??
    PROBLEM_TEXT[failureReason(error)] ??
    'We couldn’t confirm the save. Try again. You won’t get two copies.'
  );
}
