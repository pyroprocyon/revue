import { createContext } from 'react';

/** A session boundary can defer focus while its content is inert and replace a saved focus target. */
export const FocusRequestContext = createContext((target: HTMLElement | null, replaceDeferredFocusOf?: HTMLElement) => {
  if (!replaceDeferredFocusOf) target?.focus();
});

export const InteractionPausedContext = createContext(false);
