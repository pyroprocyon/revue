import { useLayoutEffect, useRef } from 'react';

/** Browsers without Element.moveBefore, such as Safari, drop keyboard focus when a focused control moves in the page. */
export function useFocusThroughMove(placedFirst: boolean) {
  const lastPlacedFirst = useRef(placedFirst);
  const focused = document.activeElement;
  useLayoutEffect(() => {
    if (lastPlacedFirst.current === placedFirst) return;
    lastPlacedFirst.current = placedFirst;
    if (document.activeElement === document.body && focused instanceof HTMLElement) {
      focused.focus({ preventScroll: true });
    }
  });
}
