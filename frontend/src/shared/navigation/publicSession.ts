import { useQueryClient } from '@tanstack/react-query';
import { createContext, useContext } from 'react';
import { remembersSignIn } from './signedInHint';

export type PublicSessionStatus = 'checking' | 'signed-in' | 'signed-out';

export const publicSessionKey = ['account', 'public-session'] as const;

export const PublicSessionContext = createContext<PublicSessionStatus>('signed-out');

export function usePublicSession() {
  return useContext(PublicSessionContext);
}

/** A failed session check also reads as signed out, but it leaves no answer here. */
export function useSignedOutConfirmed() {
  return useQueryClient().getQueryData(publicSessionKey) === false;
}

export function useLikelySignedIn() {
  const session = usePublicSession();
  const signedOutConfirmed = useSignedOutConfirmed();
  return session === 'signed-in' || (!signedOutConfirmed && remembersSignIn());
}
