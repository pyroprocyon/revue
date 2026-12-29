import { createContext, useCallback, useContext } from 'react';

/** A session boundary can defer focus while its content is inert and replace a saved focus target. */
export const FocusRequestContext = createContext((target: HTMLElement | null, replaceDeferredFocusOf?: HTMLElement) => {
  if (!replaceDeferredFocusOf) target?.focus();
});

export const InteractionPausedContext = createContext(false);

/** A button that its own action removes loses keyboard focus to the document body, so the heading takes it. */
export function usePageHeadingFocus() {
  const requestFocus = useContext(FocusRequestContext);
  return useCallback(() => {
    requestAnimationFrame(() => requestFocus(document.querySelector<HTMLElement>('main h1')));
  }, [requestFocus]);
}
