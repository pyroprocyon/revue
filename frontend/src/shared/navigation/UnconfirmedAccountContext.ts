import { createContext, type ReactNode } from 'react';

/**
 * Set while a page shows before the server confirms who is signed in, and null once it has. Until then the page sends
 * no requests and shows only what this browser saved.
 */
export type UnconfirmedAccount = Readonly<{
  failed: Readonly<{ notice: ReactNode }> | null;
  checkAgain: () => void;
}>;

export const UnconfirmedAccountContext = createContext<UnconfirmedAccount | null>(null);
