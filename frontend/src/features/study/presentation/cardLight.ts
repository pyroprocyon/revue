import { cardTurnTiming, cubicBezierTimeAt, shadeFacesAsTheyTurn, type CardTurn } from './cardTurn';

// How the next card arrives. After a rating, light from the pressed button uncovers it. A deck's cover turns over to it.
// The next card is ready at once: the old one is a picture under it, and any press ends the movement.

type PressedCard = {
  frame: Element;
  face: HTMLElement;
  box: DOMRect;
  /** Null for a deck's cover, which turns over instead. */
  light: { x: number; y: number; color: string } | null;
  leftAt?: number;
  /** The screen was drawn without the card, because the next one had to load. */
  goneFromScreen?: boolean;
};

const LIGHT_MS = 560;
const LIGHT_EASING = 'cubic-bezier(.32,.16,.24,1)';
const EDGE_GLOW_DELAY_MS = 300;
const STILL_FRESH_MS = 1000;

let pressed: PressedCard | null = null;

function pictureOf(face: HTMLElement) {
  const picture = face.cloneNode(true) as HTMLElement;
  const texts = 'h1, h2, p';
  const copies = picture.querySelectorAll<HTMLElement>(texts);
  face.querySelectorAll(texts).forEach((text, index) => {
    copies[index].style.fontSize = getComputedStyle(text).fontSize;
    // The card fits every text with these names, and must leave the picture alone.
    copies[index].classList.remove('review-question-text', 'review-reference-text');
  });
  for (const named of picture.querySelectorAll('[id]')) named.removeAttribute('id');
  picture.inert = true;
  picture.removeAttribute('aria-hidden');
  return picture;
}

function visibleFace(frame: Element) {
  return frame.querySelector<HTMLElement>('.review-face:not([aria-hidden="true"])');
}

/** Call when a control under the answer is pressed. A retry keeps the color of the rating it repeats. */
export function rememberPressedCard(frame: Element | null, target: EventTarget) {
  const button = target instanceof Element ? target.closest('button') : null;
  const face = frame && visibleFace(frame);
  if (!button || !face) return;
  const { left, top, width, height } = button.getBoundingClientRect();
  const earlier = pressed?.frame === frame ? pressed.light?.color : undefined;
  pressed = {
    frame,
    face: pictureOf(face),
    box: face.getBoundingClientRect(),
    light: { x: left + width / 2, y: top + height / 2, color: button.dataset.rating ?? earlier ?? 'next' },
  };
}

/** Call when a deck's cover is about to give way to its first card. */
export function rememberCover(frame: Element | null) {
  const face = frame && visibleFace(frame);
  if (face)
    pressed = {
      frame,
      face: pictureOf(face),
      box: face.getBoundingClientRect(),
      light: null,
      leftAt: performance.now(),
    };
}

export function forgetPressedCard() {
  pressed = null;
}

export function noteCardLeft(frame: Element) {
  const last = pressed;
  if (last?.frame !== frame) return;
  last.leftAt = performance.now();
  requestAnimationFrame(() => {
    last.goneFromScreen = true;
  });
}

/** Brings in the first child of `frame`, and returns a function that ends the movement at once. */
export function enterCard(frame: HTMLElement) {
  const last = pressed;
  const card = frame.firstElementChild;
  pressed = null;
  if (last?.leftAt === undefined || !(card instanceof HTMLElement) || typeof card.animate !== 'function') return null;
  if (performance.now() - last.leftAt > STILL_FRESH_MS) return null;
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  // The screen's own fade would make the old card flicker as it is laid over the new one.
  for (const fade of frame.closest('.screen-enter')?.getAnimations?.() ?? []) fade.finish();
  if (!last.light) return reducedMotion ? null : turnCoverOver(card, last.face);
  return uncover(frame, card, last, last.light, { reducedMotion, showOldCard: !last.goneFromScreen });
}

const MIDWAY_MS = EDGE_GLOW_DELAY_MS + 100;

/** Shows the light over the first child of `frame`, stopped where every part of it shows. */
export function drawLightMidway(frame: HTMLElement, old?: HTMLElement) {
  const card = frame.firstElementChild;
  if (!(card instanceof HTMLElement)) return;
  const box = frame.getBoundingClientRect();
  const light = { x: box.left + box.width / 2, y: box.bottom, color: 'good' };
  const last = { frame, face: pictureOf(old ?? card), box, light };
  uncover(frame, card, last, light, { reducedMotion: false, showOldCard: true });
  for (const animation of frame.getAnimations({ subtree: true })) {
    animation.pause();
    animation.currentTime = MIDWAY_MS;
  }
}

/** Draws the light over copies of both sides of the card in `frame`. */
export function drawLightAhead(frame: HTMLElement, ghost: HTMLElement) {
  const [question, answer] = ['.review-front', '.review-back'].map((side) => frame.querySelector<HTMLElement>(side));
  if (!question || !answer) return;
  const box = frame.getBoundingClientRect();
  ghost.style.cssText = `position: absolute; left: ${box.left}px; top: ${box.top}px; inline-size: ${box.width}px; block-size: ${box.height}px`;
  ghost.replaceChildren(pictureOf(question));
  drawLightMidway(ghost, answer);
}

/** The two cards take about as long as the glow. On their own, they keep a press waiting half as long. */
export function drawCrossingAhead(frame: HTMLElement, ghost: HTMLElement) {
  drawLightAhead(frame, ghost);
  for (const glow of ghost.querySelectorAll('.card-light-front, .card-light-edge, .card-light-floor')) glow.remove();
}

function runUntilStopped(animations: Animation[], added: Element[]) {
  const stop = () => {
    for (const animation of animations) animation.cancel();
    for (const element of added) element.remove();
  };
  void Promise.all(animations.map((animation) => animation.finished)).then(stop, () => undefined);
  return stop;
}

function layer(name: string, parent: Element) {
  const element = document.createElement('span');
  element.className = name;
  element.ariaHidden = 'true';
  parent.append(element);
  return element;
}

type Circle = { x: number; y: number; start: number; end: number };

const MAX_GROWTH_BETWEEN_STEPS = 1.05;

/**
 * The circle grows by scaling, and what it shows shrinks by the same amount, so the card inside stands still. Both run
 * without the main thread. An animated clip-path looks the same but restyled and repainted the card on every frame.
 * Two scales only cancel out where both have a keyframe, so the steps are close enough to keep the card still.
 */
function growingWindow({ start, end }: Circle) {
  const steps = Math.ceil(Math.log(end / start) / Math.log(MAX_GROWTH_BETWEEN_STEPS));
  const grow: Keyframe[] = [];
  const holdStill: Keyframe[] = [];
  for (let step = 0; step <= steps; step += 1) {
    const radius = start * (end / start) ** (step / steps);
    const offset = cubicBezierTimeAt(LIGHT_EASING, (radius - start) / (end - start)) ?? step / steps;
    grow.push({ offset, transform: `scale(${radius / end})` });
    holdStill.push({ offset, transform: `scale(${end / radius})` });
  }
  grow[0].offset = holdStill[0].offset = 0;
  grow[steps].offset = holdStill[steps].offset = 1;
  return { grow, holdStill };
}

function uncover(
  frame: HTMLElement,
  card: HTMLElement,
  last: PressedCard,
  { x: pressX, y: pressY, color }: NonNullable<PressedCard['light']>,
  { reducedMotion, showOldCard }: { reducedMotion: boolean; showOldCard: boolean },
) {
  const box = frame.getBoundingClientRect();
  const { borderRadius } = getComputedStyle(card);
  const light = document.createElement('span');
  light.className = 'card-light';
  light.ariaHidden = 'true';
  light.dataset.light = color;
  light.style.borderRadius = borderRadius;
  const glow = layer('card-light-edge', light);
  if (reducedMotion) {
    frame.append(light);
    return runUntilStopped(
      [glow.animate([{ opacity: 0 }, { opacity: 0.9, offset: 0.3 }, { opacity: 0 }], LIGHT_MS)],
      [light],
    );
  }

  const x = pressX - box.left;
  const y = pressY - box.top;
  const visibleHeight = Math.min(box.height, window.innerHeight - box.top);
  const circle: Circle = {
    x,
    y,
    start: Math.max(6, y - box.height),
    end: Math.hypot(Math.max(x, box.width - x), Math.max(y, visibleHeight - y)) + 6,
  };
  const { start, end } = circle;
  const moving = { duration: LIGHT_MS, easing: LIGHT_EASING };

  // Drawn at half size: at full size this circle is over 2,000 pixels wide on a phone, which Safari splits into tiles.
  const front = layer('card-light-front', light);
  front.style.cssText = `inline-size: ${end}px; left: ${x - end / 2}px; top: ${y - end / 2}px`;
  const floor = layer('card-light-floor', frame);
  floor.dataset.light = color;
  floor.style.left = `${Math.min(Math.max(x - box.width * 0.34, 0), box.width * 0.32)}px`;

  frame.append(light);
  const crossing = showOldCard ? uncoverFromOldCard(frame, light, card, last, box, circle) : [];
  return runUntilStopped(
    [
      ...crossing,
      front.animate([{ transform: `scale(${(2 * start) / end})` }, { transform: 'scale(2)' }], moving),
      front.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], LIGHT_MS),
      glow.animate([{ opacity: 0 }, { opacity: 0.8, offset: 0.35 }, { opacity: 0 }], {
        duration: LIGHT_MS,
        delay: EDGE_GLOW_DELAY_MS,
        easing: 'ease-out',
      }),
      floor.animate(
        [
          { opacity: 0, transform: 'scale(.5)' },
          { opacity: 0.85, transform: 'scale(1)', offset: 0.25 },
          { opacity: 0, transform: 'scale(1.1)' },
        ],
        moving,
      ),
    ],
    [light, floor],
  );
}

/** Lays the old card over the new one, and a picture of the new one in a growing circle over both. */
function uncoverFromOldCard(
  frame: HTMLElement,
  light: HTMLElement,
  card: HTMLElement,
  last: PressedCard,
  box: DOMRect,
  circle: Circle,
) {
  const { x, y, end } = circle;
  const { borderRadius } = light.style;
  const moved = last.box.top - box.top;
  const old = last.face;
  old.classList.add('card-light-old');
  old.style.cssText = `top: ${Math.abs(moved) < 40 ? moved : 0}px; block-size: ${last.box.height}px; border-radius: ${borderRadius}`;

  const opening = document.createElement('span');
  opening.className = 'card-light-window';
  opening.style.cssText = `inline-size: ${2 * end}px; left: ${x - end}px; top: ${y - end}px`;
  const still = layer('card-light-still', opening);
  const picture = pictureOf(card.querySelector<HTMLElement>('.review-front') ?? card);
  picture.classList.add('card-light-new');
  picture.style.cssText = `left: ${end - x}px; top: ${end - y}px; inline-size: ${box.width}px; block-size: ${box.height}px; border-radius: ${borderRadius}`;
  still.append(picture);
  light.prepend(old, opening);
  frame.dataset.crossing = '';

  const { grow, holdStill } = growingWindow(circle);
  const question = picture.querySelector('h2');
  const animations = [
    old.animate(
      [{ transform: 'none' }, { transform: 'scale(.985)', offset: 0.6 }, { transform: 'scale(.985)' }],
      LIGHT_MS,
    ),
    opening.animate(grow, LIGHT_MS),
    still.animate(holdStill, LIGHT_MS),
  ];
  if (question && picture.matches('.review-face')) {
    const settle = [{ transform: 'translateY(10px)' }, { transform: 'none' }];
    animations.push(question.animate(settle, { duration: LIGHT_MS, easing: LIGHT_EASING }));
  }
  const showCard = () => delete frame.dataset.crossing;
  void Promise.all(animations.map((animation) => animation.finished)).then(showCard, showCard);
  return animations;
}

function turnCoverOver(card: HTMLElement, cover: HTMLElement) {
  const front = card.querySelector('.review-front');
  const timing = cardTurnTiming(card);
  const edgeOn = cubicBezierTimeAt(String(timing.easing), 0.5);
  if (!front || edgeOn === undefined) return null;
  const untilEdgeOn = edgeOn * Number(timing.duration);
  cover.classList.add('card-light-cover');
  cover.ariaHidden = 'true';
  card.append(cover);
  const animation = card.animate([{ transform: 'rotateY(180deg)' }, { transform: 'rotateY(0deg)' }], timing);
  const turn: CardTurn = {
    animation,
    from: 180,
    to: 0,
    timing: { duration: timing.duration, easing: timing.easing },
  };
  shadeFacesAsTheyTurn(turn, card);
  return runUntilStopped(
    [
      animation,
      cover.animate([{ opacity: 1 }, { opacity: 1 }], untilEdgeOn),
      front.animate([{ opacity: 0 }, { opacity: 0 }], untilEdgeOn),
    ],
    [cover],
  );
}
