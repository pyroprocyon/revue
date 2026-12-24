import { useLayoutEffect, useRef, type RefObject } from 'react';
import { outsideBulkSelectionRows } from './bulkSelectionStyles';
import { isTextEntryField } from './textEntryField';
import { motionDuration } from './motion';
import { springPositions } from './sheetSpring';
import { isSecondTap, type TapPlace } from './useRepeatedTapGuard';

const PHONE_LAYOUT = '(width < 40rem)';
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';

const SETTLE_MS = 300;
const RETURN_RESPONSE_SECONDS = 0.35;
const CLOSE_RESPONSE_SECONDS = 0.3;
const REDUCED_SWAP_MS = 100;
const NEW_CONTENT_DELAY_SHARE = 0.35;
const PAST_SCREEN_EDGE_PX = 24;

const DRAG_SLOP_PX = 8;
const UPWARD_GIVE_PX = 24;
const UPWARD_GIVE_RATE = 2.4;
const CLOSING_DRAG_SHARE = 0.3;
const FLING_PX_PER_MS = 0.5;
const SPEED_WINDOW_MS = 90;
const SPEED_SAMPLES = 12;
const SCRIM_DRAG_SCALE_MS = 1000;
const CLICK_AFTER_DRAG_MS = 400;

const SCROLL_AREAS =
  '.dialog-scroll, .deck-choices, .bulk-selection-group, .exam-list-scroll, .action-confirmation-list';

type Easing = '--ease-smooth' | '--ease-snappy' | '--ease-standard';

type LeavingSheet = Readonly<{
  sheet: HTMLElement;
  scrim: HTMLElement;
  scrimOpacity: number;
  scrolled: readonly (readonly [index: number, top: number])[];
  offset: number;
  releaseSpeed: number | null;
  top: number;
}>;

type Drag = {
  pointerId: number;
  startY: number;
  offset: number;
  moved: boolean;
  dim: Animation | null;
  height: number;
  samples: { y: number; time: number }[];
};

type Tap = TapPlace & Readonly<{ control: Element; text: string | null }>;

let lastTap: Tap | null = null;
let unclaimedLeavingSheet: LeavingSheet | null = null;
let slidingAwaySheet: LeavingSheet | null = null;

function easing(token: Easing) {
  return getComputedStyle(document.documentElement).getPropertyValue(token).trim() || 'ease';
}

function prefersReducedMotion() {
  return window.matchMedia?.(REDUCED_MOTION).matches ?? false;
}

function isPhoneSheet(dialog: HTMLDialogElement) {
  return typeof dialog.animate === 'function' && (window.matchMedia?.(PHONE_LAYOUT).matches ?? false);
}

function sheetOffset(element: HTMLElement) {
  const { transform } = getComputedStyle(element);
  return transform === 'none' ? 0 : new DOMMatrixReadOnly(transform).m42;
}

function restingTop(element: HTMLElement) {
  return element.getBoundingClientRect().top - sheetOffset(element);
}

function sheetHeight(element: HTMLElement) {
  return element.getBoundingClientRect().height;
}

function scrimOpacity(dialog: HTMLDialogElement) {
  return Number.parseFloat(getComputedStyle(dialog, '::backdrop').opacity) || 0;
}

function holdCurrentPosition(dialog: HTMLDialogElement) {
  for (const animation of dialog.getAnimations()) {
    animation.commitStyles();
    animation.cancel();
  }
  dialog.style.removeProperty('opacity');
}

function slideIntoPlace(dialog: HTMLDialogElement, fromOffset: number, ms: number, token: Easing) {
  dialog.animate([{ transform: `translateY(${fromOffset}px)` }, { transform: 'none' }], {
    duration: ms,
    easing: easing(token),
  });
  dialog.style.removeProperty('transform');
}

function springFrom(element: HTMLElement, from: number, to: number, speed: number, responseSeconds: number) {
  const { positions, durationMs } = springPositions(from, to, speed, responseSeconds);
  return element.animate(
    positions.map((position) => ({ transform: `translateY(${position}px)` })),
    { duration: durationMs, fill: to === 0 ? 'none' : 'forwards' },
  );
}

function animateScrim(dialog: HTMLDialogElement, keyframes: Keyframe[], options: KeyframeAnimationOptions) {
  try {
    return dialog.animate(keyframes, { ...options, pseudoElement: '::backdrop' });
  } catch {
    // A browser that can't animate the backdrop keeps the page dimmed without a fade.
    return null;
  }
}

function fadeScrim(dialog: HTMLDialogElement, from: number, ms: number) {
  animateScrim(dialog, [{ opacity: from }, { opacity: 1 }], { duration: ms, easing: easing('--ease-standard') });
}

function clearScrimAnimations(dialog: HTMLDialogElement) {
  for (const animation of dialog.getAnimations({ subtree: true })) {
    if (animation.effect instanceof KeyframeEffect && animation.effect.pseudoElement === '::backdrop')
      animation.cancel();
  }
}

export function savesInside(dialog: HTMLElement) {
  return dialog.querySelector('[aria-busy="true"]:not([data-read-action])') !== null;
}

function holdsChangedText(dialog: HTMLDialogElement, firstValues: WeakMap<Element, string>) {
  return typedFields(dialog).some((field) => {
    const first = firstValues.get(field);
    return first !== undefined && first !== field.value;
  });
}

function rememberFirstValues(dialog: HTMLDialogElement, firstValues: WeakMap<Element, string>) {
  for (const field of typedFields(dialog)) {
    if (!firstValues.has(field)) firstValues.set(field, field.value);
  }
}

function typedFields(dialog: HTMLDialogElement) {
  return [...dialog.querySelectorAll('input, textarea')]
    .filter(isTextEntryField)
    .filter((field) => field.type !== 'search');
}

function scrollsVertically(element: Element) {
  return isScrollContainer(element) && element.scrollHeight > element.clientHeight + 1;
}

function isScrollContainer(element: Element) {
  const { overflowY } = getComputedStyle(element);
  return overflowY === 'auto' || overflowY === 'scroll';
}

function startsInScrollingArea(dialog: HTMLDialogElement, target: EventTarget | null) {
  for (let element = target instanceof Element ? target : null; element; element = element.parentElement) {
    if (scrollsVertically(element)) return true;
    if (element === dialog) return false;
  }
  return false;
}

/** A part that fits must not take the swipe that drags the sheet closed. The styles read these marks. */
function markSwipes(dialog: HTMLDialogElement, closes: boolean) {
  dialog.toggleAttribute('data-sheet-drag', closes && !scrollsVertically(dialog));
  for (const area of dialog.querySelectorAll<HTMLElement>(SCROLL_AREAS)) {
    if (isScrollContainer(area)) area.dataset.scrolls = String(scrollsVertically(area));
  }
}

function scrolledParts(root: Element) {
  return [root, ...root.querySelectorAll(outsideBulkSelectionRows)].flatMap((element, index) =>
    element.scrollTop > 0 ? [[index, element.scrollTop] as const] : [],
  );
}

function copySheet(dialog: HTMLDialogElement, releaseSpeed: number | null): LeavingSheet | null {
  if (!dialog.isConnected || !dialog.open) return null;
  const bounds = dialog.getBoundingClientRect();
  const offset = sheetOffset(dialog);
  const sheet = document.createElement('div');
  for (const { name, value } of dialog.attributes) {
    if (name !== 'id' && name !== 'open' && name !== 'style') sheet.setAttribute(name, value);
  }
  sheet.append(...Array.from(dialog.childNodes, (node) => node.cloneNode(true)));
  for (const named of sheet.querySelectorAll('[id]')) named.removeAttribute('id');
  sheet.classList.add('action-sheet-leaving');
  sheet.popover = 'manual';
  sheet.inert = true;
  sheet.setAttribute('aria-hidden', 'true');
  Object.assign(sheet.style, {
    inset: 'auto',
    top: `${bounds.top - offset}px`,
    left: `${bounds.left}px`,
    width: `${bounds.width}px`,
    height: `${bounds.height}px`,
    transform: `translateY(${offset}px)`,
  });

  const scrim = document.createElement('div');
  scrim.className = 'action-sheet-leaving-scrim';
  scrim.popover = 'manual';
  scrim.setAttribute('aria-hidden', 'true');
  scrim.style.background = getComputedStyle(dialog, '::backdrop').backgroundColor;
  const opacity = scrimOpacity(dialog);
  scrim.style.opacity = String(opacity);
  return {
    sheet,
    scrim,
    scrimOpacity: opacity,
    scrolled: scrolledParts(dialog),
    offset,
    releaseSpeed,
    top: bounds.top,
  };
}

function slideAway({ sheet, offset, releaseSpeed }: LeavingSheet) {
  const below = sheetHeight(sheet) + PAST_SCREEN_EDGE_PX;
  if (releaseSpeed !== null) return springFrom(sheet, offset, below, releaseSpeed, CLOSE_RESPONSE_SECONDS);
  return sheet.animate([{ transform: `translateY(${offset}px)` }, { transform: `translateY(${below}px)` }], {
    duration: motionDuration('--duration-spring'),
    easing: easing('--ease-smooth'),
    fill: 'forwards',
  });
}

function playLeaving(leaving: LeavingSheet) {
  const { sheet, scrim, scrolled } = leaving;
  document.body.append(scrim, sheet);
  // Popovers paint above a sheet that stays open, such as Deck settings under its discard prompt.
  scrim.showPopover();
  sheet.showPopover();
  const parts = [sheet, ...sheet.querySelectorAll(outsideBulkSelectionRows)];
  for (const [index, top] of scrolled) {
    const part = parts.at(index);
    if (part) part.scrollTop = top;
  }
  const reduced = prefersReducedMotion();
  const motion = reduced
    ? sheet.animate([{ opacity: 1 }, { opacity: 0 }], { duration: motionDuration('--duration-fade'), fill: 'forwards' })
    : slideAway(leaving);
  slidingAwaySheet = leaving;
  scrim.animate([{ opacity: scrim.style.opacity }, { opacity: 0 }], {
    duration: reduced ? motionDuration('--duration-fade') : motionDuration('--duration-spring'),
    easing: easing('--ease-standard'),
    fill: 'forwards',
  });
  void motion.finished.finally(() => removeLeaving(leaving));
}

function removeLeaving(leaving: LeavingSheet) {
  leaving.sheet.remove();
  leaving.scrim.remove();
  if (slidingAwaySheet === leaving) slidingAwaySheet = null;
}

function interruptSlidingSheet() {
  const leaving = slidingAwaySheet;
  if (!leaving) return null;
  const top = leaving.sheet.getBoundingClientRect().top;
  const scrimOpacity = Number.parseFloat(getComputedStyle(leaving.scrim).opacity);
  removeLeaving(leaving);
  return { top, scrimOpacity };
}

function leaveUnlessReplaced(leaving: LeavingSheet) {
  unclaimedLeavingSheet = leaving;
  queueMicrotask(() => {
    if (unclaimedLeavingSheet !== leaving) return;
    unclaimedLeavingSheet = null;
    playLeaving(leaving);
  });
}

function claimLeavingSheet() {
  const leaving = unclaimedLeavingSheet;
  unclaimedLeavingSheet = null;
  return leaving;
}

function enter(dialog: HTMLDialogElement) {
  const interrupted = interruptSlidingSheet();
  const replaced = claimLeavingSheet();
  if (replaced)
    fadeScrim(dialog, replaced.scrimOpacity, prefersReducedMotion() ? motionDuration('--duration-fade') : SETTLE_MS);
  if (prefersReducedMotion()) {
    if (replaced) return;
    dialog.animate([{ opacity: 0 }, { opacity: 1 }], motionDuration('--duration-fade'));
    animateScrim(dialog, [{ opacity: interrupted?.scrimOpacity ?? 0 }, { opacity: 1 }], {
      duration: motionDuration('--duration-fade'),
    });
    return;
  }
  if (replaced) {
    slideIntoPlace(dialog, replaced.top - restingTop(dialog), SETTLE_MS, '--ease-smooth');
    return;
  }
  const start = interrupted ? interrupted.top - restingTop(dialog) : sheetHeight(dialog) + PAST_SCREEN_EDGE_PX;
  slideIntoPlace(dialog, start, motionDuration('--duration-sheet'), '--ease-snappy');
  fadeScrim(dialog, interrupted?.scrimOpacity ?? 0, motionDuration('--duration-spring'));
}

function glideToNewTop(dialog: HTMLDialogElement, before: number | null) {
  const top = restingTop(dialog);
  const moved = before !== null && Math.abs(before - top) >= 1;
  if (!moved || dialog.dataset.sheetDragging !== undefined || prefersReducedMotion()) return top;
  const offset = sheetOffset(dialog);
  holdCurrentPosition(dialog);
  slideIntoPlace(dialog, before - top + offset, SETTLE_MS, '--ease-smooth');
  return top;
}

function revealNewContent(dialog: HTMLDialogElement) {
  const reduced = prefersReducedMotion();
  const keyframes = reduced
    ? [{ opacity: 0 }, { opacity: 1 }]
    : [{ opacity: 0 }, { opacity: 0, offset: NEW_CONTENT_DELAY_SHARE }, { opacity: 1 }];
  for (const child of dialog.children) child.animate(keyframes, reduced ? REDUCED_SWAP_MS : SETTLE_MS);
}

function releaseSpeed(samples: Drag['samples']) {
  const now = performance.now();
  const recent = samples.filter(({ time }) => now - time < SPEED_WINDOW_MS);
  if (recent.length < 2) return 0;
  const first = recent[0];
  const last = recent.at(-1) ?? first;
  return last.time > first.time ? (last.y - first.y) / (last.time - first.time) : 0;
}

function dragOffset(distance: number) {
  return distance >= 0 ? distance : -Math.min(UPWARD_GIVE_PX, Math.sqrt(-distance) * UPWARD_GIVE_RATE);
}

function settleBack(dialog: HTMLDialogElement, offset: number, speed: number, scrim: number) {
  dialog.style.removeProperty('transform');
  if (prefersReducedMotion()) return;
  springFrom(dialog, offset, 0, speed, RETURN_RESPONSE_SECONDS);
  fadeScrim(dialog, scrim, motionDuration('--duration-spring'));
}

/** Deck actions puts the confirming Delete where the menu's Delete was, so a double click on it deleted the deck. */
function repeatsTapThatChangedSheet(event: MouseEvent, sheet: HTMLDialogElement, pointerType: string) {
  if (!lastTap) return false;
  const controlUnchanged = sheet.contains(lastTap.control) && lastTap.control.textContent === lastTap.text;
  return !controlUnchanged && isSecondTap(event, lastTap, pointerType);
}

function rememberTap({ target, clientX, clientY, timeStamp }: MouseEvent) {
  if (!(target instanceof Element)) return;
  const control = target.closest('button, a, label, input') ?? target;
  lastTap = { control, text: control.textContent, x: clientX, y: clientY, time: timeStamp };
}

export function useActionSheet(
  dialog: RefObject<HTMLDialogElement | null>,
  { open = true, view, onCloseGesture }: Readonly<{ open?: boolean; view: string; onCloseGesture?: () => void }>,
) {
  const closeGesture = useRef(onCloseGesture);
  const releaseSpeedAtClose = useRef<number | null>(null);
  const previousTop = useRef<number | null>(null);
  const previousView = useRef(view);
  const firstValues = useRef(new WeakMap<Element, string>());
  const tapAboveClosesFrom = useRef(0);
  const fit = useRef(() => {});

  useLayoutEffect(() => {
    closeGesture.current = onCloseGesture;
  });

  useLayoutEffect(() => {
    const element = dialog.current;
    if (element?.open && isPhoneSheet(element)) {
      enter(element);
      tapAboveClosesFrom.current = performance.now() + SETTLE_MS;
    }
    return () => {
      if (!element) return;
      const phoneSheet = isPhoneSheet(element);
      const leaving = phoneSheet ? copySheet(element, releaseSpeedAtClose.current) : null;
      if (leaving) leaveUnlessReplaced(leaving);
      element.close();
      // A sheet that stays in the page can open again, and must not start where the last drag left it.
      element.style.removeProperty('transform');
      releaseSpeedAtClose.current = null;
      if (phoneSheet) for (const animation of element.getAnimations({ subtree: true })) animation.cancel();
    };
  }, [dialog, open]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const mark = () =>
      markSwipes(element, closeGesture.current !== undefined && !holdsChangedText(element, firstValues.current));
    // Card rows get their real height only once they are drawn, which no mutation reports.
    const contentSizes = new ResizeObserver(() => {
      if (!element.open || !isPhoneSheet(element)) return;
      mark();
      previousTop.current = restingTop(element);
    });
    const fitContent = () => {
      rememberFirstValues(element, firstValues.current);
      if (!element.open || !isPhoneSheet(element)) {
        previousTop.current = null;
        return;
      }
      mark();
      for (const area of element.querySelectorAll(SCROLL_AREAS))
        for (const part of [area, ...area.children]) contentSizes.observe(part);
      previousTop.current = glideToNewTop(element, previousTop.current);
    };
    fit.current = fitContent;
    // A lazy panel or an in-place confirmation changes the height without rendering this hook. A mutation is reported
    // before the next paint. In WebKit, a ResizeObserver reported a lazy panel one frame late.
    const contentChanges = new MutationObserver(fitContent);
    contentChanges.observe(element, {
      childList: true,
      characterData: true,
      subtree: true,
    });
    window.addEventListener('resize', fitContent);
    return () => {
      contentChanges.disconnect();
      contentSizes.disconnect();
      window.removeEventListener('resize', fitContent);
    };
  }, [dialog]);

  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    const viewChanged = previousTop.current !== null && previousView.current !== view;
    previousView.current = view;
    if (viewChanged && element.open && isPhoneSheet(element)) revealNewContent(element);
    fit.current();
  });

  // A passive effect runs after the sheet is painted, so a quick second click reached its buttons first.
  useLayoutEffect(() => {
    const element = dialog.current;
    if (!element) return;
    let drag: Drag | null = null;
    let ignoreClicksUntil = 0;
    let pressedAboveSheet = false;
    let pointerType = '';

    const gesturesAllowed = () =>
      closeGesture.current !== undefined &&
      element.open &&
      isPhoneSheet(element) &&
      !savesInside(element) &&
      !holdsChangedText(element, firstValues.current);

    const startDrag = (current: Drag, event: PointerEvent) => {
      current.moved = true;
      current.height = sheetHeight(element);
      element.setPointerCapture(event.pointerId);
      element.dataset.sheetDragging = '';
      holdCurrentPosition(element);
      clearScrimAnimations(element);
      current.dim = animateScrim(element, [{ opacity: 1 }, { opacity: 0 }], {
        duration: SCRIM_DRAG_SCALE_MS,
        fill: 'both',
      });
      current.dim?.pause();
      current.startY = event.clientY - sheetOffset(element);
    };

    const onPointerDown = (event: PointerEvent) => {
      // Playwright's WebKit calls the click after a touch a mouse click, so the press says which one it was.
      pointerType = event.pointerType;
      releaseSpeedAtClose.current = null;
      ignoreClicksUntil = 0;
      pressedAboveSheet = event.target === element && event.clientY < element.getBoundingClientRect().top;
      if (!event.isPrimary || pressedAboveSheet || !gesturesAllowed()) return;
      if (startsInScrollingArea(element, event.target)) return;
      drag = {
        pointerId: event.pointerId,
        startY: event.clientY,
        offset: 0,
        moved: false,
        dim: null,
        height: 0,
        samples: [],
      };
    };

    const onPointerMove = (event: PointerEvent) => {
      if (drag?.pointerId !== event.pointerId) return;
      if (!drag.moved) {
        if (Math.abs(event.clientY - drag.startY) < DRAG_SLOP_PX) return;
        startDrag(drag, event);
      }
      drag.offset = dragOffset(event.clientY - drag.startY);
      drag.samples.push({ y: event.clientY, time: performance.now() });
      if (drag.samples.length > SPEED_SAMPLES) drag.samples.shift();
      element.style.transform = `translateY(${drag.offset}px)`;
      if (drag.dim) drag.dim.currentTime = (Math.max(0, drag.offset) / drag.height) * SCRIM_DRAG_SCALE_MS;
    };

    const returnToRest = (offset: number, speed: number) => {
      const scrim = scrimOpacity(element);
      clearScrimAnimations(element);
      settleBack(element, offset, speed, scrim);
    };

    const onPointerEnd = (event: PointerEvent) => {
      if (drag?.pointerId !== event.pointerId) return;
      const { moved, offset, height, samples } = drag;
      drag = null;
      if (!moved) return;
      delete element.dataset.sheetDragging;
      ignoreClicksUntil = performance.now() + CLICK_AFTER_DRAG_MS;
      const released = event.type === 'pointerup';
      const speed = released ? releaseSpeed(samples) : 0;
      const close = released ? closeGesture.current : undefined;
      if (close && (offset > height * CLOSING_DRAG_SHARE || speed > FLING_PX_PER_MS)) {
        releaseSpeedAtClose.current = Math.max(speed, 0) * 1000;
        close();
        requestAnimationFrame(() => {
          if (element.isConnected && element.open) returnToRest(offset, 0);
        });
        return;
      }
      const pulledAboveRest = offset < 0;
      returnToRest(offset, pulledAboveRest ? 0 : speed * 1000);
    };

    const onMouseDown = (event: MouseEvent) => {
      // The press alone moves focus to the new button under it.
      if (repeatsTapThatChangedSheet(event, element, pointerType)) event.preventDefault();
    };

    const onClick = (event: MouseEvent) => {
      if (performance.now() < ignoreClicksUntil || repeatsTapThatChangedSheet(event, element, pointerType)) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      rememberTap(event);
      const tappedAboveSheet =
        pressedAboveSheet &&
        performance.now() >= tapAboveClosesFrom.current &&
        event.clientY < element.getBoundingClientRect().top;
      pressedAboveSheet = false;
      if (event.target === element && tappedAboveSheet && gesturesAllowed()) {
        closeGesture.current?.();
      }
    };

    const onTouchMove = (event: TouchEvent) => {
      // Without this, a flick starts Chromium's own fling, and the next tap after the sheet closes only stops it.
      if (drag?.moved && event.cancelable) event.preventDefault();
    };

    const onLostCapture = (event: PointerEvent) => {
      if (event.target === element) onPointerEnd(event);
    };

    element.addEventListener('pointerdown', onPointerDown);
    element.addEventListener('pointermove', onPointerMove);
    element.addEventListener('pointerup', onPointerEnd);
    element.addEventListener('pointercancel', onPointerEnd);
    element.addEventListener('lostpointercapture', onLostCapture);
    element.addEventListener('touchmove', onTouchMove, { passive: false });
    element.addEventListener('mousedown', onMouseDown);
    element.addEventListener('click', onClick, { capture: true });
    return () => {
      element.removeEventListener('pointerdown', onPointerDown);
      element.removeEventListener('pointermove', onPointerMove);
      element.removeEventListener('pointerup', onPointerEnd);
      element.removeEventListener('pointercancel', onPointerEnd);
      element.removeEventListener('lostpointercapture', onLostCapture);
      element.removeEventListener('touchmove', onTouchMove);
      element.removeEventListener('mousedown', onMouseDown);
      element.removeEventListener('click', onClick, { capture: true });
    };
  }, [dialog]);
}
