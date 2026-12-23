import { useLayoutEffect, type RefObject } from 'react';

/** Keeps a form's buttons on screen, because a problem adds lines above them that can push them below it. */
export function useVisibleActions(action: RefObject<HTMLElement | null>, problem: unknown) {
  useLayoutEffect(() => {
    const card = action.current?.closest('section');
    if (!card) return;
    // Only one scroll can run, because a second smooth scroll cancels the first.
    const pinnedAbove = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const coveredBelow = Number.parseFloat(getComputedStyle(card).scrollMarginBottom) || 0;
    const room = window.innerHeight - pinnedAbove - coveredBelow;
    const target = card.offsetHeight <= room ? card : action.current?.parentElement;
    target?.scrollIntoView?.({ block: 'nearest' });
  }, [action, problem]);
}
