import { useCallback, useLayoutEffect, useRef, useState } from 'react';
import { handShape, LIGHT_PERCENT_PER_CARD, placeCard, placeShelfLight, type HandShape } from './aceHandLayout';
import { prefersReducedMotion } from '../../../shared/ui/motion';
import { foilOf, followingLight, leanToward } from './foilLean';
import { hasSettled, springToward } from './settlingSpring';

const DRAG_STARTS_AT_PX = 6;
const LONGEST_FRAME_MS = 34;
const VELOCITY_WINDOW_MS = 100;
/** A release faster than this, in cards per ms, brings in one more card. */
const FLICK_SPEED = 0.0012;
const FASTEST_RELEASE = 0.009;
const PULL_PAST_THE_ENDS = 0.3;
/** Under half a card, so the card at the end stays in front. */
const LONGEST_PULL_PAST_THE_ENDS = 0.4;
const WHEEL_STEP_PX = 50;
const WHEEL_REST_MS = 180;
const WHEEL_PAUSE_MS = 250;
const CORNER_TEXT_ROOM_PX = 9;
/**
 * Safari redraws a whole card when its z-index or visibility changes, or when its opacity reaches or leaves 0 or 1. That
 * froze a drag past the Queens and Kings for up to 0.1 s on an iPhone. So depth stacks the cards while they move, and
 * their opacity stays just inside its ends. At rest the z-index follows, for browsers that ignore depth. The gap is more
 * than a leaning card reaches.
 */
const DEPTH_BETWEEN_CARDS_PX = 200;
const LEAST_OPACITY = 0.001;
const MOST_OPACITY = 0.999;

type Hand = { show: (index: number) => void; stop: () => void };
type Drag = { x: number; position: number; trail: { x: number; time: number }[] };

/** A custom property on the shelf restyled every card on each frame, about 7 times the style work in Chromium at 4x CPU slowdown. */
function addShelfLight(surface: HTMLElement) {
  const area = document.createElement('span');
  const light = document.createElement('span');
  area.className = 'shelf-light-area';
  light.className = 'shelf-light';
  area.append(light);
  surface.append(area);
  return { area, light };
}

/** Moves the cards outside React, because a drag changes them on every frame. */
function startHand(shelf: HTMLElement, first: number, showInFront: (index: number) => void): Hand {
  const hand = shelf.querySelector<HTMLElement>('.ace-hand')!;
  const plank = shelf.querySelector<HTMLElement>('.ace-plank')!;
  const sky = shelf.querySelector<HTMLElement>('.shelf-sky')!;
  const cardElements = [...hand.querySelectorAll<HTMLElement>('.ace-card')];
  // Before the first style is read, because each of these changes makes the browser style the cards again.
  const shelfLights = [hand, plank].map(addShelfLight);
  cardElements.forEach((card, index) => card.toggleAttribute('data-behind', index !== first));
  const cards = cardElements.map((card) => {
    const part = (name: string) => card.querySelector<HTMLElement>(`.ace-card-${name}`)!;
    return {
      card,
      front: part('front'),
      left: part('left'),
      right: part('right'),
      light: part('light'),
      shade: part('shade'),
      castLight: getComputedStyle(card).getPropertyValue('--ace-cast-light'),
      foil: foilOf(card),
    };
  });
  const last = cards.length - 1;
  /** The others stay fully transparent, which browsers don't draw, so Wins opens sooner. */
  const shownOnce = new Set<HTMLElement>();
  const light = followingLight();
  let pointer: { id: number; x: number; y: number } | undefined;
  let shape: HandShape = handShape({ width: 0, height: 0 }, cards.length);
  let cornersFit = true;
  let position = first;
  let target = first;
  let velocity = 0;
  let frame = 0;
  let frameTime = 0;
  let press: { id: number; x: number } | null = null;
  let drag: Drag | null = null;
  let draggedLast = false;
  let wheelPixels = 0;
  let wheelRestsUntil = 0;
  let wheelTurnedAt = 0;

  const place = (keepsMoving = false) => {
    const { across, down } = light.spot();
    const inFront = Math.round(position);
    const isAtRest = !keepsMoving && !drag && position === target;
    cards.forEach(({ card, front, left, right, light: band, shade, foil }, index) => {
      const at = placeCard(shape, index, position);
      const cornerText = cornersFit ? at.cornerText : 0;
      const nearness = foil ? Math.max(0, 1 - 2 * Math.abs(at.offset)) : 0;
      const lean = leanToward({ across: across * nearness, down: down * nearness });
      const layer = index <= inFront ? last + index : last - index;
      card.style.transform = `translate3d(calc(-50% + ${at.x.toFixed(2)}px), ${(-at.lift).toFixed(2)}px, ${layer * DEPTH_BETWEEN_CARDS_PX}px) rotate(${at.turn.toFixed(3)}deg) scale(${at.scale.toFixed(4)})${lean}`;
      if (at.opacity > 0) shownOnce.add(card);
      const leastOpacity = shownOnce.has(card) ? LEAST_OPACITY : 0;
      card.style.opacity = Math.min(MOST_OPACITY, Math.max(leastOpacity, at.opacity)).toFixed(3);
      card.style.pointerEvents = at.opacity === 0 ? 'none' : '';
      card.toggleAttribute('data-behind', index !== inFront);
      if (isAtRest) card.style.zIndex = String(layer);
      front.style.opacity = at.frontText.toFixed(3);
      left.style.opacity = String(at.offset < 0 ? cornerText : 0);
      right.style.opacity = String(at.offset > 0 ? cornerText : 0);
      band.style.transform = `translateX(${(at.light + across * nearness * LIGHT_PERCENT_PER_CARD).toFixed(2)}%)`;
      foil?.shine(at.offset + across * nearness);
      shade.style.opacity = at.shade.toFixed(3);
    });
    const shelfLight = placeShelfLight(shape, position, drag ? 0 : velocity);
    const castLight = cards[inFront]?.castLight ?? '';
    sky.style.color = castLight;
    for (const { light: glow } of shelfLights) {
      glow.style.color = castLight;
      glow.style.transform = `translateX(${shelfLight.x.toFixed(2)}px)`;
      glow.style.opacity = shelfLight.strength.toFixed(3);
    }
  };
  const measure = () => {
    const space = { width: hand.clientWidth, height: hand.clientHeight };
    if (space.width === 0) return;
    shape = handShape(space, cards.length);
    // Read before the write below, or the browser lays out the page twice.
    cornersFit = cards.every(({ left }) => left.offsetWidth + CORNER_TEXT_ROOM_PX <= shape.step);
    shelf.style.setProperty('--shelf-width', shape.shelfWidth === undefined ? '' : `${shape.shelfWidth}px`);
    place();
  };
  /** The card's place at rest decides, because its own edges move while it leans. */
  const aimLight = ({ x, y }: { x: number; y: number }) => {
    const inFront = Math.round(position);
    const space = hand.getBoundingClientRect();
    const middle = space.x + space.width / 2 + placeCard(shape, inFront, inFront).x;
    const across = (x - middle) / (shape.cardWidth / 2);
    const isOnFrontCard = Math.abs(across) <= 1 && y >= space.bottom - shape.cardHeight && y <= space.bottom;
    if (!isOnFrontCard) return light.rest();
    light.moveTo({ across, down: (y - space.y - space.height / 2) / (space.height / 2) });
  };
  const move = (now: number) => {
    frame = 0;
    const elapsed = Math.max(0, Math.min(LONGEST_FRAME_MS, now - frameTime));
    frameTime = now;
    if (pointer) aimLight(pointer);
    let isMoving = light.keepsMovingAfter(elapsed);
    if (!drag) {
      ({ position, velocity } = springToward(target, { position, velocity }, elapsed));
      if (hasSettled(target, { position, velocity })) {
        position = target;
        velocity = 0;
      } else {
        isMoving = true;
      }
    }
    place(isMoving);
    if (isMoving) frame = requestAnimationFrame(move);
  };
  const nextFrame = () => {
    if (frame) return;
    frameTime = performance.now();
    frame = requestAnimationFrame(move);
  };
  const show = (index: number) => {
    target = Math.min(last, Math.max(0, index));
    showInFront(target);
    if (prefersReducedMotion()) {
      position = target;
      velocity = 0;
    }
    nextFrame();
  };

  const leanToPointer = (event: PointerEvent) => {
    const { pointerId, clientX, clientY } = event;
    const isAnotherFinger = pointer && pointer.id !== pointerId && !event.isPrimary;
    if (isAnotherFinger) return;
    if (prefersReducedMotion()) return stopLeaning(event);
    pointer = { id: pointerId, x: clientX, y: clientY };
    nextFrame();
  };
  const stopLeaning = ({ pointerId }: PointerEvent) => {
    if (pointer?.id !== pointerId) return;
    pointer = undefined;
    light.rest();
    nextFrame();
  };
  const pressHand = (event: PointerEvent) => {
    if (event.button !== 0 || press) return;
    press = { id: event.pointerId, x: event.clientX };
    draggedLast = false;
  };
  const dragHand = (event: PointerEvent) => {
    if (event.pointerId !== press?.id) return;
    // A menu opened by the press can keep the release from this page.
    if (event.buttons === 0) return release(event);
    if (!drag) {
      if (Math.abs(event.clientX - press.x) <= DRAG_STARTS_AT_PX) return;
      hand.setPointerCapture(event.pointerId);
      hand.dataset.dragging = '';
      drag = { x: event.clientX, position, trail: [] };
      draggedLast = true;
    }
    drag.trail.push({ x: event.clientX, time: event.timeStamp });
    const pulled = drag.position - (event.clientX - drag.x) / dragPixelsPerCard();
    const inside = Math.min(last, Math.max(0, pulled));
    const past = (pulled - inside) * PULL_PAST_THE_ENDS;
    position = inside + Math.min(LONGEST_PULL_PAST_THE_ENDS, Math.max(-LONGEST_PULL_PAST_THE_ENDS, past));
    nextFrame();
  };
  const dragPixelsPerCard = () => Math.min(110, Math.max(64, shape.step * 1.35));
  const release = (event: PointerEvent) => {
    if (event.pointerId !== press?.id) return;
    press = null;
    if (!drag) return;
    const { trail } = drag;
    const end = trail.at(-1)!;
    const start = trail.find(({ time }) => event.timeStamp - time <= VELOCITY_WINDOW_MS) ?? end;
    const speed = (start.x - end.x) / dragPixelsPerCard() / Math.max(1, event.timeStamp - start.time);
    drag = null;
    delete hand.dataset.dragging;
    velocity = Math.min(FASTEST_RELEASE, Math.max(-FASTEST_RELEASE, speed));
    show(cardAfterRelease(speed));
  };
  const cardAfterRelease = (speed: number) => {
    const nearest = Math.round(position);
    if (Math.abs(speed) <= FLICK_SPEED) return nearest;
    return speed > 0 ? Math.max(nearest, Math.floor(position) + 1) : Math.min(nearest, Math.ceil(position) - 1);
  };
  const pressCard = (event: MouseEvent) => {
    if (draggedLast) {
      draggedLast = false;
      return;
    }
    const card = (event.target as Element).closest('.ace-card');
    const index = cards.findIndex((each) => each.card === card);
    if (index >= 0 && index !== target) show(index);
  };
  const pressKey = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const index = { ArrowLeft: target - 1, ArrowRight: target + 1, Home: 0, End: last }[event.key];
    if (index === undefined) return;
    event.preventDefault();
    show(index);
  };
  const turnWheel = (event: WheelEvent) => {
    if (event.ctrlKey || Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    if (event.timeStamp - wheelTurnedAt > WHEEL_PAUSE_MS) wheelPixels = 0;
    wheelTurnedAt = event.timeStamp;
    if (event.timeStamp < wheelRestsUntil) return;
    wheelPixels += event.deltaX;
    if (Math.abs(wheelPixels) < WHEEL_STEP_PX) return;
    show(target + Math.sign(wheelPixels));
    wheelPixels = 0;
    wheelRestsUntil = event.timeStamp + WHEEL_REST_MS;
  };

  /** Safari selects the page's text during a mouse drag, and the next drag then moves that text instead of the cards. */
  const keepText = (event: Event) => event.preventDefault();

  measure();
  const sizeChanges = new ResizeObserver(measure);
  sizeChanges.observe(hand);
  const listeners = new AbortController();
  const { signal } = listeners;
  if (last > 0) {
    hand.addEventListener('pointerdown', pressHand, { signal });
    hand.addEventListener('pointermove', dragHand, { signal });
    window.addEventListener('pointerup', release, { signal });
    window.addEventListener('pointercancel', release, { signal });
    hand.addEventListener('click', pressCard, { signal });
    shelf.addEventListener('selectstart', keepText, { signal });
    shelf.addEventListener('dragstart', keepText, { signal });
    shelf.addEventListener('keydown', pressKey, { signal });
    shelf.addEventListener('wheel', turnWheel, { passive: false, signal });
  }
  if (cards.some(({ foil }) => foil)) {
    for (const over of ['pointerdown', 'pointermove'] as const) hand.addEventListener(over, leanToPointer, { signal });
    hand.addEventListener('pointerleave', stopLeaning, { signal });
  }
  return {
    show,
    stop() {
      listeners.abort();
      sizeChanges.disconnect();
      cancelAnimationFrame(frame);
      for (const { area } of shelfLights) area.remove();
    },
  };
}

/** `count` is the number of cards. The card at `first` starts in front. */
export function useAceHand(count: number, first: number) {
  const shelfRef = useRef<HTMLElement>(null);
  const handRef = useRef<Hand>(null);
  const [opening] = useState(first);
  const [front, setFront] = useState({ index: opening, moved: false });
  useLayoutEffect(() => {
    if (!shelfRef.current) return;
    const hand = startHand(shelfRef.current, opening, (index) => setFront({ index, moved: true }));
    handRef.current = hand;
    return () => hand.stop();
  }, [count, opening]);
  const show = useCallback((index: number) => handRef.current?.show(index), []);
  return { shelfRef, front, show };
}
