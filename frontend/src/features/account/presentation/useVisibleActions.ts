import { useLayoutEffect, type RefObject } from 'react';

/**
 * Keeps a form's buttons on screen, because a problem adds lines above them that can push them below it. When the whole
 * card doesn't fit, it shows the parent of `anchor`, so that parent must hold everything to keep in view.
 */
export function useVisibleActions(anchor: RefObject<HTMLElement | null>, problem: unknown) {
  useLayoutEffect(() => {
    const card = anchor.current?.closest('section');
    if (!card) return;
    // Only one scroll can run, because a second smooth scroll cancels the first.
    const pinnedAbove = Number.parseFloat(getComputedStyle(document.documentElement).scrollPaddingTop) || 0;
    const coveredBelow = Number.parseFloat(getComputedStyle(card).scrollMarginBottom) || 0;
    const room = window.innerHeight - pinnedAbove - coveredBelow;
    const target = card.offsetHeight <= room ? card : anchor.current?.parentElement;
    target?.scrollIntoView?.({ block: 'nearest' });
  }, [anchor, problem]);
}
