import { createContext, useContext } from 'react';

export type DraftGuard = {
  hasDrafts: () => boolean;
  register: (id: string) => () => void;
  confirm: (action: () => void) => void;
  clear: () => void;
};
export const DraftContext = createContext<DraftGuard | null>(null);
export const HasDraftsContext = createContext(false);

export function useReadDeckDrafts() {
  return useContext(DraftContext)?.hasDrafts;
}

export function useHasUnsavedDeckChanges() {
  return useContext(HasDraftsContext);
}
