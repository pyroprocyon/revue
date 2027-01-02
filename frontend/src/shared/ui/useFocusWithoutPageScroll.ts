import { useLayoutEffect, type RefObject } from 'react';
import { observeTouchPointer } from './observeTouchPointer';
import { isTextEntryField } from './textEntryField';

// When Safari on iOS focuses a field from a tap or from its keyboard arrows, it scrolls the page to center that
// field in the visible area a few hundred milliseconds after the keyboard opens, so a screen that follows the
// keyboard jumps. Focusing the field again with preventScroll while the previous element loses focus skips that
// scroll. A tap that starts while the page body has focus has nothing to blur, so focus first moves to the field's
// focusable container, as it also does when the keyboard's Done button leaves the field.
export function useFocusWithoutPageScroll(scope: RefObject<HTMLElement | null>) {
  // A sheet can focus its field in a layout effect, before any passive effect has run.
  useLayoutEffect(() => {
    const screen = scope.current;
    if (!screen) return;
    const screenField = (target: EventTarget | null) =>
      target instanceof Element && isTextEntryField(target) && screen.contains(target) ? target : null;

    const stopObserving = observeTouchPointer(() => {
      const prepareTap = (event: TouchEvent) => {
        const field = screenField(event.target);
        const focused = document.activeElement;
        if (field && (!focused || focused === document.body)) focusContainer(field);
      };
      const focusWithoutScroll = (event: FocusEvent) => {
        const next = screenField(event.relatedTarget);
        const left = screenField(event.target);
        if (next) next.focus({ preventScroll: true });
        else if (event.relatedTarget === null && left) focusContainer(left);
      };

      document.addEventListener('touchstart', prepareTap, { capture: true, passive: true });
      document.addEventListener('blur', focusWithoutScroll, true);
      return () => {
        document.removeEventListener('touchstart', prepareTap, { capture: true });
        document.removeEventListener('blur', focusWithoutScroll, true);
      };
    });
    return () => {
      stopObserving?.();
      // WebKit sends no blur event for a focused field that leaves the page, so the keyboard's closing went unnoticed.
      // An iPhone keeps the focus on the field when a button such as Close is tapped.
      screenField(document.activeElement)?.blur();
    };
  }, [scope]);
}

function focusContainer(field: Element) {
  field.parentElement?.closest<HTMLElement>('[tabindex]')?.focus({ preventScroll: true });
}
