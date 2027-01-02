import { useEffect, type RefObject } from 'react';
import { observeTouchPointer } from './observeTouchPointer';
import { isTextEntryField } from './textEntryField';
import { followsSoftwareKeyboard, visibleViewportEdges } from './useSoftwareKeyboard';

const FIELD_CLEARANCE = 8;
const KEYBOARD_ROOM = '--touch-field-scroll-room';
/** Marks a form's main button, which stays in view with the focused field when both fit there. */
const KEPT_WITH_FIELD = '[data-kept-with-field]';

type FieldScope = 'page' | 'pane' | 'pinnedPane';

export function useTouchFieldVisibility(
  ref: RefObject<HTMLElement | null>,
  mode: FieldScope = 'page',
  scrollRoomRef?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    const scope = ref.current;
    if (!scope) return;
    const scrollRoom = scrollRoomRef?.current ?? scope;
    return observeTouchPointer(() => trackFields(scope, mode, scrollRoom));
  }, [ref, mode, scrollRoomRef]);
}

function trackFields(scope: HTMLElement, mode: FieldScope, scrollRoom: HTMLElement) {
  const viewport = window.visualViewport;
  let frame: number | undefined;
  let disclosure: HTMLDetailsElement | null = null;
  let typed: EventTarget | null = null;

  const update = () => {
    frame = undefined;
    const field = focusedTextField(scope);
    const target = disclosure?.open ? disclosure : field;
    const followEnd =
      target === typed && target instanceof HTMLTextAreaElement && target.selectionEnd === target.value.length;
    disclosure = null;
    typed = null;
    const { top: viewportTop, bottom: viewportBottom } = visibleViewportEdges(field !== null);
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

  const paneResize = new ResizeObserver(schedule);
  if (mode !== 'page') scope.addEventListener('click', revealDisclosure);
  if (mode !== 'page' || scope.querySelector(KEPT_WITH_FIELD)) paneResize.observe(scope);
  scope.addEventListener('focusin', schedule);
  scope.addEventListener('focusout', schedule);
  scope.addEventListener('input', onInput);
  window.addEventListener('resize', schedule);
  viewport?.addEventListener('resize', schedule);
  viewport?.addEventListener('scroll', schedule);
  if (focusedTextField(scope)) schedule();
  return () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    scrollRoom.style.removeProperty(KEYBOARD_ROOM);
    paneResize.disconnect();
    scope.removeEventListener('click', revealDisclosure);
    scope.removeEventListener('focusin', schedule);
    scope.removeEventListener('focusout', schedule);
    scope.removeEventListener('input', onInput);
    window.removeEventListener('resize', schedule);
    viewport?.removeEventListener('resize', schedule);
    viewport?.removeEventListener('scroll', schedule);
  };
}

function keepFieldVisible(
  scope: HTMLElement,
  mode: FieldScope,
  target: HTMLElement,
  viewportTop: number,
  viewportBottom: number,
  followEnd: boolean,
) {
  const header = scope.querySelector('[data-card-form-bar]');
  if (mode !== 'page' && getComputedStyle(scope).overflowY === 'auto') {
    const followsKeyboard = followsSoftwareKeyboard(scope);
    const alignPane = () => {
      const bounds = scope.getBoundingClientRect();
      const visibleTop = followsKeyboard ? bounds.top : Math.max(bounds.top, viewportTop);
      const visibleBottom = followsKeyboard ? bounds.bottom : Math.min(bounds.bottom, viewportBottom);
      const top = Math.max(visibleTop, header?.getBoundingClientRect().bottom ?? 0);
      scrollFieldIntoView(scope, target, top, visibleBottom, followEnd);
    };
    alignPane();
    const pinnedWhileTyping = mode === 'pinnedPane' && isTextEntryField(target);
    if (pinnedWhileTyping || scope.closest('dialog[open]')) return;
    // The pane can scroll locally while still sitting partly below the visual viewport.
    const pageScroll = window.scrollY;
    scrollFieldIntoView(window, target, viewportTop, viewportBottom, followEnd);
    if (window.scrollY !== pageScroll) alignPane();
    return;
  }
  const headerBounds = header?.getBoundingClientRect();
  const top =
    headerBounds && headerBounds.top <= viewportTop + 1 ? Math.max(viewportTop, headerBounds.bottom) : viewportTop;
  scrollFieldIntoView(window, target, top, viewportBottom, followEnd, keptEnd(scope, viewportBottom));
}

/** Where the kept button ends, with the room it needs below it. Without a keyboard, that clears the phone navigation. */
function keptEnd(scope: HTMLElement, viewportBottom: number) {
  const button = scope.querySelector(KEPT_WITH_FIELD);
  if (!button) return undefined;
  const keyboardCoversPage = viewportBottom < window.innerHeight;
  const clearance = keyboardCoversPage
    ? FIELD_CLEARANCE
    : Number.parseFloat(getComputedStyle(button).scrollMarginBottom);
  return button.getBoundingClientRect().bottom + clearance;
}

function focusedTextField(scope: HTMLElement) {
  // WebKit can keep the focus on a field for a frame after its page turns inert.
  if (scope.closest('[inert]')) return null;
  const active = document.activeElement;
  return scope.contains(active) && isTextEntryField(active) ? active : null;
}

/** Scrolls only the sheet and the parts inside it, never the page behind it. */
export function revealFieldInSheet(sheet: HTMLElement, field: HTMLElement) {
  for (let area = field.parentElement; area && sheet.contains(area); area = area.parentElement) {
    if (area.scrollHeight <= area.clientHeight) continue;
    const { top, bottom } = area.getBoundingClientRect();
    scrollFieldIntoView(area, field, top, bottom, false);
  }
}

function scrollFieldIntoView(
  scroller: HTMLElement | Window,
  target: HTMLElement,
  top: number,
  bottom: number,
  followEnd: boolean,
  keptEnd?: number,
) {
  if (bottom <= top) return;
  const field = target.getBoundingClientRect();
  const label = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target.labels?.[0] : null;
  const start = Math.min(field.top, label?.getBoundingClientRect().top ?? field.top) - FIELD_CLEARANCE;
  const fieldEnd = field.bottom + FIELD_CLEARANCE;
  const end = keptEnd !== undefined && keptEnd - start <= bottom - top ? keptEnd : fieldEnd;
  const above = start - top;
  const below = end - bottom;
  const fieldFits = fieldEnd - start <= bottom - top;
  let distance = above < 0 ? above : Math.min(above, Math.max(0, below));
  if (!fieldFits && target instanceof HTMLTextAreaElement && field.bottom > top && field.top < bottom) {
    distance = followEnd ? Math.max(0, below) : 0;
  }
  if (Math.abs(distance) > 1) scroller.scrollBy({ top: distance, behavior: 'instant' });
}
