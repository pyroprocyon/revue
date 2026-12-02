import { useEffect, type RefObject } from 'react';
import { observeTouchPointer } from './observeTouchPointer';

const FIELD_CLEARANCE = 8;
const KEYBOARD_ROOM = '--touch-field-scroll-room';

export function useTouchFieldVisibility(
  ref: RefObject<HTMLElement | null>,
  mode: 'page' | 'pane' = 'page',
  scrollRoomRef?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const scope = ref.current;
    if (!scope) return;
    const scrollRoom = scrollRoomRef?.current ?? scope;
    return observeTouchPointer(() => trackFields(scope, mode, scrollRoom));
  }, [ref, mode, scrollRoomRef]);
}

function trackFields(scope: HTMLElement, mode: 'page' | 'pane', scrollRoom: HTMLElement) {
  const viewport = window.visualViewport;
  let frame: number | undefined;
  let disclosure: HTMLDetailsElement | null = null;
  let typed: EventTarget | null = null;

  const update = () => {
    frame = undefined;
    const target = disclosure?.open ? disclosure : focusedTextField(scope);
    const followEnd =
      target === typed && target instanceof HTMLTextAreaElement && target.selectionEnd === target.value.length;
    disclosure = null;
    typed = null;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
    const room = Math.max(0, window.innerHeight - viewportBottom);
    if (!room) scrollRoom.style.removeProperty(KEYBOARD_ROOM);
    if (!target) return;
    if (room) scrollRoom.style.setProperty(KEYBOARD_ROOM, `${room + FIELD_CLEARANCE}px`);
    keepFieldVisible(scope, mode, target, viewportTop, viewportBottom, followEnd);
  };

  const schedule = () => {
    frame ??= requestAnimationFrame(update);
  };
  const revealDisclosure = (event: MouseEvent) => {
    if (!(event.target instanceof Element)) return;
    const details = event.target.closest('summary')?.parentElement;
    if (!(details instanceof HTMLDetailsElement) || details.open) return;
    disclosure = details;
    schedule();
  };
  const onInput = (event: Event) => {
    if (!(event.target instanceof HTMLTextAreaElement)) return;
    typed = event.target;
    schedule();
  };

  if (mode === 'pane') scope.addEventListener('click', revealDisclosure);
  scope.addEventListener('focusin', schedule);
  scope.addEventListener('input', onInput);
  window.addEventListener('resize', schedule);
  viewport?.addEventListener('resize', schedule);
  viewport?.addEventListener('scroll', schedule);
  if (focusedTextField(scope)) schedule();
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    scrollRoom.style.removeProperty(KEYBOARD_ROOM);
    scope.removeEventListener('click', revealDisclosure);
    scope.removeEventListener('focusin', schedule);
    scope.removeEventListener('input', onInput);
    window.removeEventListener('resize', schedule);
    viewport?.removeEventListener('resize', schedule);
    viewport?.removeEventListener('scroll', schedule);
  };
}

function keepFieldVisible(
  scope: HTMLElement,
  mode: 'page' | 'pane',
  target: HTMLElement,
  viewportTop: number,
  viewportBottom: number,
  followEnd: boolean,
) {
  const header = scope.querySelector('[data-card-form-bar]');
  if (mode === 'pane' && getComputedStyle(scope).overflowY === 'auto') {
    const alignPane = () => {
      const bounds = scope.getBoundingClientRect();
      const top = Math.max(bounds.top, viewportTop, header?.getBoundingClientRect().bottom ?? 0);
      const bottom = Math.min(bounds.bottom, viewportBottom);
      scrollFieldIntoView(scope, target, top, bottom, followEnd);
    };
    alignPane();
    if (scope.closest('dialog[open]')) return;
    // The pane can scroll locally while still sitting partly below the visual viewport.
    const pageScroll = window.scrollY;
    scrollFieldIntoView(window, target, viewportTop, viewportBottom, followEnd);
    if (window.scrollY !== pageScroll) alignPane();
    return;
  }
  const headerBounds = header?.getBoundingClientRect();
  const top =
    headerBounds && headerBounds.top <= viewportTop + 1 ? Math.max(viewportTop, headerBounds.bottom) : viewportTop;
  scrollFieldIntoView(window, target, top, viewportBottom, followEnd);
}

function focusedTextField(scope: HTMLElement) {
  const active = document.activeElement;
  if (!scope.contains(active)) return null;
  if (active instanceof HTMLTextAreaElement) return active;
  if (
    active instanceof HTMLInputElement &&
    ['text', 'password', 'email', 'search', 'tel', 'url'].includes(active.type)
  ) {
    return active;
  }
  return null;
}

function scrollFieldIntoView(
  scroller: HTMLElement | Window,
  target: HTMLElement,
  top: number,
  bottom: number,
  followEnd: boolean,
) {
  if (bottom <= top) return;
  const field = target.getBoundingClientRect();
  const label = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target.labels?.[0] : null;
  const start = Math.min(field.top, label?.getBoundingClientRect().top ?? field.top) - FIELD_CLEARANCE;
  const above = start - top;
  const below = field.bottom + FIELD_CLEARANCE - bottom;
  const fieldFits = field.bottom + FIELD_CLEARANCE - start <= bottom - top;
  let distance = above < 0 ? above : Math.min(above, Math.max(0, below));
  if (!fieldFits && target instanceof HTMLTextAreaElement && field.bottom > top && field.top < bottom) {
    distance = followEnd ? Math.max(0, below) : 0;
  }
  if (Math.abs(distance) > 1) scroller.scrollBy({ top: distance, behavior: 'instant' });
}
