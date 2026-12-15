import { createContext, useContext, type ComponentType } from 'react';

export type DiscardPrompt = ComponentType<Readonly<{ onStay: () => void; onDiscard: () => void }>>;

export type DraftGuard = {
  hasDrafts: () => boolean;
  /** Editors bring the prompt with them, so pages without an editor don't download it and it opens offline. */
  register: (id: string, prompt: DiscardPrompt) => () => void;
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
