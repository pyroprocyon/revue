import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { createScrollWheelSteps, SCROLL_REST_MS } from './scrollWheelSteps';

const MOUSE_DRAG_STARTS_AT_PX = 4;
const TOUCH_DRAG_STARTS_AT_PX = 10;
const VELOCITY_WINDOW_MS = 100;
const LONGEST_FRAME_MS = 34;
/** Android's carousels settle on this spring: stiffness 400, no bounce. */
const SPRING_PER_MS = Math.sqrt(400) / 1000;
/** How far a release glides, in ms of its speed. iOS calls this rate fast: it slows by 1% per ms. */
const GLIDE_MS = 100;
const NEXT_CARD_FROM = 0.15;

const share = (value: number) => Math.max(0, Math.min(1, value)).toFixed(3);

type Wheel = {
  bringIn: (card: HTMLElement, face: HTMLElement) => boolean;
  moveBy: (cards: number) => void;
  stop: () => void;
};

function startWheel(list: HTMLElement, middle: number, showCurrent: (index: number) => void): Wheel {
  const cards = [...list.children] as HTMLElement[];
  const count = cards.length;
  const parts = cards.map((card) => ({
    card,
    glow: card.querySelector<HTMLElement>('.landing-card-glow')!,
    tones: [...card.querySelectorAll<HTMLElement>('.landing-card-tone')],
    texts: [...card.querySelectorAll<HTMLElement>('.landing-card-text')],
  }));
  let shape = { step: 1, tilt: 0, drop: 0, textReach: count, textFade: 1 };
  let position = middle;
  let velocity = 0;
  let target = middle;
  let drag: { x: number; position: number; step: number; trail: { x: number; time: number }[] } | null = null;
  let press: { x: number; y: number } | null = null;
  let frame = 0;
  let frameTime = 0;
  let pageScrolledAt = -Infinity;
  let sidewaysRest = 0;
  const scrollWheelStepsFor = createScrollWheelSteps();

  const loop = (index: number) => ((index % count) + count) % count;
  const offsetOf = (index: number, from: number) => loop(index - from + count / 2) - count / 2;
  const readShape = () => {
    const styles = getComputedStyle(list);
    const read = (name: string) => Number.parseFloat(styles.getPropertyValue(name)) || 0;
    shape = {
      step: cards[0].offsetWidth || 1,
      tilt: read('--card-tilt'),
      drop: read('--card-drop'),
      textReach: read('--card-text-reach'),
      textFade: read('--card-text-fade') || 1,
    };
  };

  const place = () => {
    parts.forEach(({ card, glow, tones, texts }, index) => {
      const offset = offsetOf(index, position);
      const distance = Math.abs(offset);
      const drop = offset * offset * shape.drop * shape.step;
      card.style.transform = `translate(${(offset * 100).toFixed(2)}%, ${drop.toFixed(2)}px) rotate(${(offset * shape.tilt).toFixed(3)}deg)`;
      card.style.opacity = share((count / 2 - distance) * 2.5);
      glow.style.opacity = share(1 - distance);
      for (const tone of tones) tone.style.opacity = share(distance / Math.floor(count / 2));
      for (const text of texts) text.style.opacity = share((shape.textReach - distance) / shape.textFade);
    });
    showCurrent(loop(Math.round(position)));
  };
  const nextFrame = () => {
    if (frame) return;
    readShape();
    frameTime = performance.now();
    frame = requestAnimationFrame(move);
  };
  const move = (now: number) => {
    frame = 0;
    const elapsed = Math.max(0, Math.min(LONGEST_FRAME_MS, now - frameTime));
    frameTime = now;
    if (!drag && !sidewaysRest) {
      const distance = position - target;
      const pull = velocity + SPRING_PER_MS * distance;
      const decay = Math.exp(-SPRING_PER_MS * elapsed);
      position = target + (distance + pull * elapsed) * decay;
      velocity = (velocity - SPRING_PER_MS * pull * elapsed) * decay;
      if (Math.abs(position - target) < 0.001 && Math.abs(velocity) < 0.0001) {
        position = target = loop(target);
        velocity = 0;
      } else {
        frame = requestAnimationFrame(move);
      }
    }
    place();
  };
  const settleOn = (next: number) => {
    clearTimeout(sidewaysRest);
    sidewaysRest = 0;
    target = next;
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      position = target;
      velocity = 0;
    }
    nextFrame();
  };
  const settleAlong = (direction: number) => {
    const landing = position + velocity * GLIDE_MS;
    settleOn(Math.round(landing + Math.sign(direction) * (0.5 - NEXT_CARD_FROM)));
  };

  const pressCard = (event: PointerEvent) => {
    if (event.isPrimary && event.button === 0) press = { x: event.clientX, y: event.clientY };
  };
  const dragCards = (event: PointerEvent) => {
    if (!press || !event.isPrimary) return;
    if (event.buttons === 0) {
      release();
      return;
    }
    if (!drag) {
      const sideways = Math.abs(event.clientX - press.x);
      const dragStartsAt = event.pointerType === 'mouse' ? MOUSE_DRAG_STARTS_AT_PX : TOUCH_DRAG_STARTS_AT_PX;
      if (sideways < dragStartsAt || sideways < Math.abs(event.clientY - press.y)) return;
      list.setPointerCapture(event.pointerId);
      list.dataset.dragging = '';
      clearTimeout(sidewaysRest);
      sidewaysRest = 0;
      drag = { x: event.clientX, position, step: shape.step, trail: [] };
    }
    drag.trail.push({ x: event.clientX, time: event.timeStamp });
    position = drag.position - (event.clientX - drag.x) / drag.step;
    nextFrame();
  };
  const release = (event?: PointerEvent) => {
    if (event && !event.isPrimary) return;
    press = null;
    if (!drag) return;
    const { trail, position: start, step } = drag;
    const last = trail.at(-1)!;
    const releaseTime = event?.timeStamp ?? last.time;
    const first = trail.find(({ time }) => releaseTime - time <= VELOCITY_WINDOW_MS) ?? last;
    velocity = (first.x - last.x) / step / Math.max(releaseTime - first.time, 1);
    drag = null;
    delete list.dataset.dragging;
    settleAlong(velocity || position - start);
  };

  const pageCanScroll = (down: boolean) => {
    const { scrollTop, scrollHeight, clientHeight } = document.documentElement;
    return down ? scrollTop + clientHeight < scrollHeight - 1 : scrollTop > 1;
  };
  const turnWheel = (event: WheelEvent) => {
    if (event.ctrlKey || drag) return;
    const sideways = Math.abs(event.deltaX) > Math.abs(event.deltaY);
    const delta = sideways ? event.deltaX : event.deltaY;
    if (!delta) return;
    if (!sideways && (pageCanScroll(delta > 0) || event.timeStamp - pageScrolledAt < SCROLL_REST_MS)) {
      pageScrolledAt = event.timeStamp;
      return;
    }
    event.preventDefault();
    if (sideways) {
      trackSideways(delta);
      return;
    }
    const steps = scrollWheelStepsFor(event, shape.step);
    if (steps) settleOn(target + steps);
  };
  const trackSideways = (pixels: number) => {
    position += pixels / shape.step;
    target = Math.round(position);
    velocity = 0;
    clearTimeout(sidewaysRest);
    sidewaysRest = window.setTimeout(() => {
      settleAlong(pixels);
    }, SCROLL_REST_MS);
    nextFrame();
  };

  const reshape = () => {
    readShape();
    place();
  };

  reshape();
  const sizeChanges = new ResizeObserver(reshape);
  sizeChanges.observe(cards[0]);
  sizeChanges.observe(list);
  const listeners = new AbortController();
  const { signal } = listeners;
  list.addEventListener('pointerdown', pressCard, { signal });
  list.addEventListener('pointermove', dragCards, { signal });
  list.addEventListener('pointerup', release, { signal });
  list.addEventListener('pointercancel', release, { signal });
  list.addEventListener('wheel', turnWheel, { passive: false, signal });

  return {
    bringIn(card, face) {
      const room = list.getBoundingClientRect();
      const { left, right } = face.getBoundingClientRect();
      const offset = offsetOf(cards.indexOf(card), target);
      if (offset === 0 || (left >= room.left && right <= room.right)) return false;
      const wholeOnEachSide = Math.floor((room.width - face.offsetWidth) / 2 / shape.step);
      settleOn(target + offset - Math.sign(offset) * Math.min(wholeOnEachSide, Math.abs(offset) - 1));
      return true;
    },
    moveBy(cards) {
      settleOn(target + cards);
    },
    stop() {
      listeners.abort();
      sizeChanges.disconnect();
      clearTimeout(sidewaysRest);
      cancelAnimationFrame(frame);
    },
  };
}

export function useCardWheel(middle: number) {
  const listRef = useRef<HTMLUListElement>(null);
  const wheelRef = useRef<Wheel>(null);
  const [current, setCurrent] = useState(middle);

  useLayoutEffect(() => {
    if (!listRef.current) return;
    const wheel = startWheel(listRef.current, middle, setCurrent);
    wheelRef.current = wheel;
    return () => wheel.stop();
  }, [middle]);

  const bringIn = useCallback((face: HTMLElement) => {
    const card = face.closest('li');
    return card !== null && (wheelRef.current?.bringIn(card, face) ?? false);
  }, []);

  const moveBy = useCallback((cards: number) => wheelRef.current?.moveBy(cards), []);

  return { listRef, current, bringIn, moveBy };
}
