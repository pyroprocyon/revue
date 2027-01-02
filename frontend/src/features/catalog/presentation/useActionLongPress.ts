import { useEffect, useRef, type MouseEvent, type PointerEvent } from 'react';

export const HOLD_MS = 480;
const HOLD_TOLERANCE_PX = 10;

type HoldTarget = 'library' | 'card';

type Hold = {
  anchor: HTMLElement;
  listItem: HTMLElement;
  pointerId: number;
  x: number;
  y: number;
  timer: number;
};

type HoldOptions = Readonly<{
  /** A mouse has no hold, so a right click or the Menu key opens the same actions. */
  opensOnContextMenu?: boolean;
  /** Marks the list item during the hold, so its row can sink under the finger. */
  marksRow?: boolean;
  onHoldStart?: () => void;
}>;

const holdSelector: Record<HoldTarget, string> = {
  library: 'a[data-library-deck]',
  card: 'button[data-card-hold]',
};

function heldItem(eventTarget: EventTarget | null, target: HoldTarget) {
  const anchor = eventTarget instanceof Element ? eventTarget.closest<HTMLElement>(holdSelector[target]) : null;
  const id = target === 'library' ? anchor?.dataset.libraryDeck : anchor?.dataset.cardHold;
  return anchor && id ? { anchor, id } : null;
}

export function useActionLongPress(
  openActions: (id: string, trigger: HTMLElement) => void,
  target: HoldTarget = 'library',
  { opensOnContextMenu = false, marksRow = false, onHoldStart }: HoldOptions = {},
) {
  const pending = useRef<Hold | null>(null);
  const opened = useRef<HTMLElement | null>(null);

  function cancelHold() {
    if (!pending.current) return;
    window.clearTimeout(pending.current.timer);
    delete pending.current.listItem.dataset.holding;
    pending.current = null;
  }

  useEffect(() => {
    window.addEventListener('blur', cancelHold);
    return () => {
      window.removeEventListener('blur', cancelHold);
      cancelHold();
    };
  }, []);

  function onPointerDown(event: PointerEvent<HTMLElement>) {
    cancelHold();
    opened.current = null;
    if (!event.isPrimary || event.button !== 0 || event.pointerType === 'mouse') return;
    const item = heldItem(event.target, target);
    if (!item) return;
    const { anchor, id } = item;
    const timer = window.setTimeout(() => {
      cancelHold();
      if (!anchor.isConnected || !anchor.getClientRects().length) return;
      const trigger =
        target === 'library' ? anchor.parentElement?.querySelector<HTMLButtonElement>('[data-deck-more]') : anchor;
      if (!trigger) return;
      opened.current = anchor;
      openActions(id, trigger);
    }, HOLD_MS);
    const listItem = anchor.closest('li') ?? anchor;
    pending.current = { anchor, listItem, pointerId: event.pointerId, x: event.clientX, y: event.clientY, timer };
    if (marksRow) listItem.dataset.holding = '';
    onHoldStart?.();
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
    const held = pending.current?.anchor ?? opened.current;
    if (held?.contains(event.target as Node)) {
      event.preventDefault();
      return;
    }
    const item = opensOnContextMenu ? heldItem(event.target, target) : null;
    if (!item) return;
    event.preventDefault();
    openActions(item.id, item.anchor);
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
