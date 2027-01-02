import { createContext, useCallback, useContext } from 'react';
import { isTextEntryField } from './textEntryField';

/** An open dialog locks the page behind it, but iOS still scrolls that page to reach a field in a sheet sliding in. */
export function focusRequested(target: HTMLElement | null) {
  target?.focus({ preventScroll: isTextEntryField(target) && target.closest('dialog[open]') !== null });
}

/** A session boundary can defer focus while its content is inert and replace a saved focus target. */
export const FocusRequestContext = createContext((target: HTMLElement | null, replaceDeferredFocusOf?: HTMLElement) => {
  if (!replaceDeferredFocusOf) focusRequested(target);
});

export const InteractionPausedContext = createContext(false);

/** A button that its own action removes loses keyboard focus to the document body, so the heading takes it. */
export function usePageHeadingFocus() {
  const requestFocus = useContext(FocusRequestContext);
  return useCallback(() => {
    requestAnimationFrame(() => requestFocus(document.querySelector<HTMLElement>('main h1')));
  }, [requestFocus]);
}
