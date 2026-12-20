import { useLayoutEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const DOUBLE_TAP_MS = 500;
const DOUBLE_TAP_PX = 48;

type Click = Readonly<{ detail: number; clientX: number; clientY: number; timeStamp: number }>;
export type TapPlace = Readonly<{ x: number; y: number; time: number }>;

export function isSecondTap(event: Click, first: TapPlace, pointerType: string) {
  const fromKeyboard = event.detail === 0;
  if (fromKeyboard) return false;
  if (pointerType === 'mouse') return event.detail > 1;
  const distance = Math.hypot(event.clientX - first.x, event.clientY - first.y);
  return event.timeStamp - first.time < DOUBLE_TAP_MS && distance < DOUBLE_TAP_PX;
}

/**
 * Ignores the second half of a double tap when the first half moved the content, because it would reach a button the
 * learner didn't aim at. `shown` changes whenever the content moves.
 */
export function useRepeatedTapGuard(shown: string) {
  const lastTap = useRef<TapPlace | null>(null);
  const movedSinceTap = useRef(false);
  const pointerType = useRef('');

  useLayoutEffect(() => {
    movedSinceTap.current = true;
  }, [shown]);

  function repeatsTap(event: MouseEvent<HTMLElement>) {
    return (
      movedSinceTap.current && lastTap.current !== null && isSecondTap(event, lastTap.current, pointerType.current)
    );
  }

  return {
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      // WebKit in Playwright calls the click after a touch a mouse click, so the press says which one it was.
      pointerType.current = event.pointerType;
    },
    onMouseDownCapture(event: MouseEvent<HTMLElement>) {
      // The press alone moves focus to the button now under it.
      if (repeatsTap(event)) event.preventDefault();
    },
    onClickCapture(event: MouseEvent<HTMLElement>) {
      if (repeatsTap(event)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      movedSinceTap.current = false;
      lastTap.current = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    },
  };
}
