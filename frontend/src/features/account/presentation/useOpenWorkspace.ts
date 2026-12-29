import { useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { useNavigate } from 'react-router';
import { deckKeys, libraryKeys, pendingLoginKey, reviewKeys } from '../../../shared/cache/queryKeys';
import { publicSessionKey } from '../../../shared/navigation/publicSession';
import type { RouteState } from '../../../shared/navigation/routeState';
import { rememberLastLearner, saveSignedInHint } from '../../../shared/navigation/signedInHint';
import { forgetConfirmedProfile } from './confirmedProfile';

/** Opens a private page for the learner the server just signed in, without an earlier learner's cached data. */
export function useOpenWorkspace() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  return useCallback(
    async (username: string, path: string, state?: RouteState) => {
      await queryClient.cancelQueries({ queryKey: publicSessionKey, exact: true });
      queryClient.removeQueries({ queryKey: libraryKeys.all });
      queryClient.removeQueries({ queryKey: reviewKeys.all });
      queryClient.removeQueries({ queryKey: deckKeys.all });
      forgetConfirmedProfile(queryClient);
      queryClient.setQueryData(pendingLoginKey, username);
      queryClient.setQueryData(publicSessionKey, true);
      // Leaving this page can skip the public layout's own update, so save the hint here too.
      saveSignedInHint(true);
      rememberLastLearner(username);
      await navigate(path, { replace: true, state });
    },
    [queryClient, navigate],
  );
}
