import { useLayoutEffect, useRef } from 'react';
import { motionDuration, prefersReducedMotion } from '../../../../shared/ui/motion';

const DRAG_STARTS_AT_PX = 6;
const TURNS_OVER_FROM = 0.3;
const FLICK_PX_PER_MOVE = 8;
const FULL_TURN_IN_CARD_WIDTHS = 1.25;
/** The last 8% of a turn widens the card by only 3%, but takes over 200 ms, which looked like loading. */
const LOOKS_TURNED_FROM = 0.92;

type CardTurn = { turnOver: () => void; stop: () => void };

/**
 * Turns a card over under the finger. The card narrows and widens flat, because the 3D turn stuttered on an iPhone.
 * `progress` runs from 0 for face down to 1 for face up.
 */
function startCardTurn(card: HTMLElement, showProgress: (progress: number) => void, onTurned: () => void): CardTurn {
  let progress = 0;
  let press: { x: number; lastX: number; speed: number; moved: boolean } | null = null;
  let frame = 0;
  let finished = false;

  const show = (value: number) => {
    progress = Math.min(1, Math.max(0, value));
    showProgress(progress);
  };
  const settle = (target: number) => {
    cancelAnimationFrame(frame);
    const start = progress;
    const startTime = performance.now();
    const duration = prefersReducedMotion()
      ? 0
      : motionDuration('--duration-leave') + motionDuration('--duration-spring') * Math.abs(target - start);
    const step = (now: number) => {
      const share = duration ? Math.min(1, Math.max(0, now - startTime) / duration) : 1;
      show(start + (target - start) * (1 - (1 - share) ** 3));
      if (finished && progress >= LOOKS_TURNED_FROM) onTurned();
      else if (share < 1) frame = requestAnimationFrame(step);
    };
    step(startTime);
  };
  const turnOver = () => {
    if (finished) return;
    finished = true;
    settle(1);
  };
  const turnFor = (x: number) => Math.abs(x - (press?.x ?? x)) / (card.offsetWidth * FULL_TURN_IN_CARD_WIDTHS);

  const pressCard = (event: PointerEvent) => {
    if (finished || !event.isPrimary || event.button !== 0) return;
    cancelAnimationFrame(frame);
    press = { x: event.clientX, lastX: event.clientX, speed: 0, moved: false };
    card.setPointerCapture(event.pointerId);
  };
  const drag = (event: PointerEvent) => {
    if (!press || finished || !event.isPrimary) return;
    press.speed = (event.clientX - press.lastX) * Math.sign(event.clientX - press.x);
    press.lastX = event.clientX;
    press.moved ||= Math.abs(event.clientX - press.x) > DRAG_STARTS_AT_PX;
    if (!prefersReducedMotion()) show(turnFor(event.clientX));
  };
  const release = (event: PointerEvent) => {
    if (!press || finished || !event.isPrimary) return;
    const tapped = !press.moved;
    const turns = tapped || turnFor(event.clientX) > TURNS_OVER_FROM || press.speed > FLICK_PX_PER_MOVE;
    press = null;
    if (turns) turnOver();
    else settle(0);
  };
  const cancel = (event: PointerEvent) => {
    if (!press || finished || !event.isPrimary) return;
    press = null;
    settle(0);
  };

  show(0);
  const listeners = new AbortController();
  const { signal } = listeners;
  card.addEventListener('pointerdown', pressCard, { signal });
  card.addEventListener('pointermove', drag, { signal });
  card.addEventListener('pointerup', release, { signal });
  card.addEventListener('pointercancel', cancel, { signal });
  return {
    turnOver,
    stop() {
      listeners.abort();
      cancelAnimationFrame(frame);
    },
  };
}

/** The card turns only while `canTurn`, and lies face up once that ends. */
export function useCardTurn(canTurn: boolean, onTurned: () => void) {
  const cardRef = useRef<HTMLDivElement>(null);
  const turnRef = useRef<CardTurn>(null);
  const latestOnTurned = useRef(onTurned);
  useLayoutEffect(() => {
    latestOnTurned.current = onTurned;
  });
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card || !canTurn) return;
    const [front, back] = card.children as HTMLCollectionOf<HTMLElement>;
    const showProgress = (progress: number) => {
      const width = Math.cos(progress * Math.PI);
      front.style.transform = `scaleX(${Math.max(0, -width)})`;
      back.style.transform = `scaleX(${Math.max(0, width)})`;
    };
    const turn = startCardTurn(card, showProgress, () => latestOnTurned.current());
    turnRef.current = turn;
    return () => {
      turn.stop();
      front.style.removeProperty('transform');
    };
  }, [canTurn]);
  return { cardRef, turnOver: () => turnRef.current?.turnOver() };
}
