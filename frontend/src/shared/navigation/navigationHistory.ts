import type { History } from 'history';
import { createContext, useCallback, useContext } from 'react';
import { useLocation } from 'react-router';

export const NavigationHistory = createContext<History | null>(null);

/**
 * For a delayed URL write. An effect's old timer is cleared only after the next paint, so it can still run after a
 * navigation and would undo it.
 */
export function useShowsLatestLocation() {
  const history = useContext(NavigationHistory);
  const { key } = useLocation();
  return useCallback(() => !history || history.location.key === key, [history, key]);
}
