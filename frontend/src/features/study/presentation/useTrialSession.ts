import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { useLocation } from 'react-router';
import { rateTrial, startTrial, type TrialSession } from '../domain/trialSession';
import type { Rating } from './ratings';

/**
 * The ratings of the trial on this page. A finished trial stays with its entry in the browser's history for a few
 * minutes, so Back from sign-up returns to its end, with Save and Share, instead of to the first card.
 */
export function useTrialSession(cardCount: number) {
  const { key, pathname } = useLocation();
  const client = useQueryClient();
  const [openedAt] = useState(() => ['finished-trial', pathname, key]);
  const [session, setSession] = useState(() => {
    const finished = client.getQueryData<TrialSession>(openedAt);
    return finished?.cardCount === cardCount ? finished : startTrial(cardCount);
  });
  useEffect(() => {
    if (session.ratings.length === session.cardCount) client.setQueryData(openedAt, session);
  }, [client, openedAt, session]);
  return {
    ratings: session.ratings,
    addRating: (rating: Rating) => setSession((current) => rateTrial(current, rating)),
  };
}
