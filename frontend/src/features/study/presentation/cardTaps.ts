import { useRef, type MouseEvent, type PointerEvent, type RefObject } from 'react';
import { isSecondTap, type TapPlace } from '../../../shared/ui/useRepeatedTapGuard';

let lastTap: (TapPlace & { card: Element | null }) | null = null;

/** Remembers a tap outside a card, such as Try 5 cards, as the one that brings the next screen. */
export function rememberTap({ clientX, clientY, timeStamp }: MouseEvent, card: Element | null = null) {
  lastTap = { card, x: clientX, y: clientY, time: timeStamp };
}

/**
 * A rating, Skip or Try 5 cards puts the next screen's buttons under the same finger. The second half of a double tap
 * there would open the answer, save a deck, or press "I don't know", which saves a miss. Spread these handlers on the
 * buttons of each card, with its element, and on the finish that follows the last card. `onClickCapture` returns whether
 * it ignored the click.
 */
export function useNextScreenTapGuard(card?: RefObject<Element | null>) {
  const pointerType = useRef('');
  return {
    onPointerDownCapture(event: PointerEvent) {
      pointerType.current = event.pointerType;
    },
    onClickCapture(event: MouseEvent) {
      const current = card?.current ?? null;
      if (lastTap && lastTap.card !== current && isSecondTap(event, lastTap, pointerType.current)) {
        event.preventDefault();
        event.stopPropagation();
        return true;
      }
      rememberTap(event, current);
      return false;
    },
  };
}
