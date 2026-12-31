import { useLayoutEffect, useRef, type PointerEvent } from 'react';
import { prefersReducedMotion } from '../../../../shared/ui/motion';

const PX_PER_CARD = 56;
const FLICK_PX_PER_MS = 0.4;
const RESTED_AFTER_MS = 80;
const CARDS_PER_FLICK_SPEED = 2;
const MOST_CARDS_PER_FLICK = 3;
const FLICK_DEALS_EVERY_MS = 140;
const BUTTON_DEALS_EVERY_MS = 240;

type Swipe = { x: number; lastX: number; lastTime: number; speed: number; startedAt: number };

/**
 * A swipe deals the next cards, and a fast one keeps dealing. `dealUpTo` deals one card after another for a button.
 * `deal` ignores places past the ends of the hand. The cards stop when `canDeal` ends.
 */
export function useDealingCards(index: number, deal: (index: number) => void, canDeal: boolean) {
  const swipe = useRef<Swipe | null>(null);
  const timer = useRef(0);
  const stopDealing = () => {
    clearInterval(timer.current);
  };
  // A plain effect runs a frame later, so on a busy computer one more card came.
  useLayoutEffect(() => stopDealing, [canDeal]);

  function keepDealing(cards: number, direction: number, everyMs: number) {
    stopDealing();
    if (!canDeal) return;
    if (prefersReducedMotion()) {
      deal(index + direction * cards);
      return;
    }
    let dealt = 0;
    timer.current = window.setInterval(() => {
      dealt += 1;
      deal(index + direction * dealt);
      if (dealt >= cards) stopDealing();
    }, everyMs);
  }

  function dealUpTo(last: number) {
    keepDealing(last - index, 1, BUTTON_DEALS_EVERY_MS);
  }

  function start(event: PointerEvent<HTMLElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    stopDealing();
    event.currentTarget.setPointerCapture(event.pointerId);
    swipe.current = { x: event.clientX, lastX: event.clientX, lastTime: event.timeStamp, speed: 0, startedAt: index };
  }

  function move(event: PointerEvent<HTMLElement>) {
    const current = swipe.current;
    if (!current || !event.isPrimary) return;
    const elapsed = event.timeStamp - current.lastTime;
    if (elapsed > 0) current.speed = (0.7 * (current.lastX - event.clientX)) / elapsed + 0.3 * current.speed;
    current.lastX = event.clientX;
    current.lastTime = event.timeStamp;
    deal(current.startedAt + Math.round((current.x - event.clientX) / PX_PER_CARD));
  }

  function release(event: PointerEvent<HTMLElement>) {
    const current = swipe.current;
    if (!current || !event.isPrimary) return;
    swipe.current = null;
    const { speed, lastTime } = current;
    if (Math.abs(speed) <= FLICK_PX_PER_MS || event.timeStamp - lastTime >= RESTED_AFTER_MS) return;
    const direction = Math.sign(speed);
    const cards = Math.min(MOST_CARDS_PER_FLICK, Math.round(Math.abs(speed) * CARDS_PER_FLICK_SPEED));
    keepDealing(cards, direction, FLICK_DEALS_EVERY_MS);
  }

  return {
    dealUpTo,
    stopDealing,
    handlers: {
      onPointerDown: start,
      onPointerMove: move,
      onPointerUp: release,
      onPointerCancel(event: PointerEvent<HTMLElement>) {
        if (event.isPrimary) swipe.current = null;
      },
    },
  };
}
