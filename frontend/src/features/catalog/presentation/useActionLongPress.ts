import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

const HOLD_MS = 480;
const HOLD_TOLERANCE_PX = 10;

type Hold = {
  anchor: HTMLElement;
  pointerId: number;
  x: number;
  y: number;
  timer: number;
};

export function useActionLongPress(
  openActions: (id: string, trigger: HTMLElement) => void,
  target: 'library' | 'card' = 'library',
  enabled = true,
) {
  const pending = useRef<Hold | null>(null);
  const opened = useRef<HTMLElement | null>(null);

  function cancelHold() {
    if (pending.current) window.clearTimeout(pending.current.timer);
    pending.current = null;
  }

  useEffect(() => {
    if (!enabled) return;
    window.addEventListener('blur', cancelHold);
    return () => {
      window.removeEventListener('blur', cancelHold);
      cancelHold();
    };
  }, [enabled]);

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    cancelHold();
    opened.current = null;
    if (!event.isPrimary || event.button !== 0 || event.pointerType === 'mouse') return;
    const selector = target === 'library' ? 'a[data-library-deck]' : 'button[data-card-hold]';
    const anchor = event.target instanceof Element ? event.target.closest<HTMLElement>(selector) : null;
    const id = target === 'library' ? anchor?.dataset.libraryDeck : anchor?.dataset.cardHold;
    if (!anchor || !id) return;
    const timer = window.setTimeout(() => {
      pending.current = null;
      if (!anchor.isConnected || !anchor.getClientRects().length) return;
      const trigger =
        target === 'library' ? anchor.parentElement?.querySelector<HTMLButtonElement>('[data-deck-more]') : anchor;
      if (!trigger) return;
      opened.current = anchor;
      openActions(id, trigger);
    }, HOLD_MS);
    pending.current = { anchor, pointerId: event.pointerId, x: event.clientX, y: event.clientY, timer };
  }

  function onPointerMove(event: PointerEvent<HTMLElement>) {
    const hold = pending.current;
    if (
      hold?.pointerId === event.pointerId &&
      Math.hypot(event.clientX - hold.x, event.clientY - hold.y) > HOLD_TOLERANCE_PX
    ) {
      cancelHold();
    }
  }

  function onClickCapture(event: MouseEvent<HTMLElement>) {
    const anchor = opened.current;
    const target = event.target;
    if (!anchor || event.detail === 0 || !(target instanceof Element)) return;
    if (!anchor.contains(target) && !target.closest('dialog[data-action-menu]')) return;
    opened.current = null;
    event.preventDefault();
    event.stopPropagation();
  }

  function onContextMenu(event: MouseEvent<HTMLElement>) {
    const anchor = pending.current?.anchor ?? opened.current;
    if (anchor?.contains(event.target as Node)) event.preventDefault();
  }

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp: cancelHold,
    onPointerCancel: cancelHold,
    onPointerLeave: cancelHold,
    onScrollCapture: cancelHold,
    onClickCapture,
    onContextMenu,
  };
}
