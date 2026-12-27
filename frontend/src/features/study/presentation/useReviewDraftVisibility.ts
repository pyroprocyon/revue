import { useEffect, useLayoutEffect, type RefObject } from 'react';
import {
  followsSoftwareKeyboard,
  useSoftwareKeyboard,
  visibleViewportEdges,
} from '../../../shared/ui/useSoftwareKeyboard';
import { useFocusWithoutPageScroll } from '../../../shared/ui/useFocusWithoutPageScroll';

const DRAFT_CLEARANCE = 8;
const SCROLL_ROOM = '--review-draft-scroll-room';
const KEYBOARD_TOP = '--keyboard-viewport-top';
const KEYBOARD_HEIGHT = '--keyboard-viewport-height';

export function useReviewDraftVisibility(editorRef: RefObject<HTMLDetailsElement | null>, canEdit: boolean) {
  const keyboard = useSoftwareKeyboard(editorRef);
  useFocusWithoutPageScroll(editorRef);

  useLayoutEffect(() => {
    const layout = editorRef.current?.closest<HTMLElement>('.study-layout');
    if (!layout || !keyboard || !canEdit) return;
    layout.dataset.keyboardOpen = '';
    layout.style.setProperty(KEYBOARD_TOP, `${keyboard.top}px`);
    layout.style.setProperty(KEYBOARD_HEIGHT, `${keyboard.height}px`);
    return () => {
      delete layout.dataset.keyboardOpen;
      layout.style.removeProperty(KEYBOARD_TOP);
      layout.style.removeProperty(KEYBOARD_HEIGHT);
    };
  }, [editorRef, keyboard, canEdit]);

  useEffect(() => {
    if (!canEdit) return;
    const editor = editorRef.current;
    const draft = editor?.querySelector('textarea');
    const content = editor?.closest<HTMLElement>('.review-card-content');
    const flow = content?.closest<HTMLElement>('.review-flow');
    if (!editor || !draft || !content || !flow) return;
    return trackDraft(editor, draft, content, flow);
  }, [editorRef, canEdit]);
}

function trackDraft(editor: HTMLDetailsElement, draft: HTMLTextAreaElement, content: HTMLElement, flow: HTMLElement) {
  const question = content.querySelector<HTMLElement>('.review-front .review-reading');
  const viewport = window.visualViewport;
  let frame: number | undefined;
  let revealRequested = false;

  const stop = () => {
    if (frame !== undefined) cancelAnimationFrame(frame);
    frame = undefined;
    revealRequested = false;
    content.style.removeProperty(SCROLL_ROOM);
    flow.style.removeProperty(SCROLL_ROOM);
    if (question?.hasAttribute('tabindex')) {
      question.removeAttribute('tabindex');
      question.scrollTop = 0;
    }
  };

  const queueVisibility = (reveal: boolean) => {
    if (!editor.open) {
      stop();
      return;
    }
    revealRequested ||= reveal;
    frame ??= requestAnimationFrame(() => {
      const reveal = revealRequested;
      frame = undefined;
      revealRequested = false;
      if (!editor.open) return;
      keepDraftVisible(editor, draft, content, flow, reveal);
      if (
        question &&
        question.scrollHeight > question.clientHeight &&
        getComputedStyle(question).overflowY === 'auto'
      ) {
        question.tabIndex = 0;
      } else {
        question?.removeAttribute('tabindex');
      }
    });
  };

  const schedule = () => queueVisibility(true);
  const correctOverscroll = () => {
    if (document.activeElement === draft) queueVisibility(false);
  };
  const resize = new ResizeObserver(schedule);
  resize.observe(editor);
  resize.observe(content, { box: 'border-box' });
  if (question) resize.observe(question);
  editor.addEventListener('toggle', schedule);
  draft.addEventListener('focus', schedule);
  draft.addEventListener('input', schedule);
  draft.addEventListener('blur', schedule);
  content.addEventListener('scroll', correctOverscroll, { passive: true });
  window.addEventListener('scroll', correctOverscroll, { passive: true });
  window.addEventListener('resize', schedule);
  viewport?.addEventListener('resize', schedule);
  viewport?.addEventListener('scroll', schedule);
  schedule();
  return () => {
    stop();
    resize.disconnect();
    editor.removeEventListener('toggle', schedule);
    draft.removeEventListener('focus', schedule);
    draft.removeEventListener('input', schedule);
    draft.removeEventListener('blur', schedule);
    content.removeEventListener('scroll', correctOverscroll);
    window.removeEventListener('scroll', correctOverscroll);
    window.removeEventListener('resize', schedule);
    viewport?.removeEventListener('resize', schedule);
    viewport?.removeEventListener('scroll', schedule);
  };
}

function keepDraftVisible(
  editor: HTMLDetailsElement,
  draft: HTMLTextAreaElement,
  content: HTMLElement,
  flow: HTMLElement,
  reveal: boolean,
) {
  const scrollArea = getComputedStyle(content).overflowY === 'auto' ? content : null;
  const bounds = scrollArea?.getBoundingClientRect();
  const focused = document.activeElement === draft;
  const { top: viewportTop, bottom: viewportBottom } = visibleViewportEdges(focused);
  const visible = visibleContentEdges(content, bounds, viewportTop, viewportBottom);
  const top = visible.top + DRAFT_CLEARANCE;
  const bottom = visible.bottom - DRAFT_CLEARANCE;
  const height = bottom - top;
  if (height <= 0) return;

  const panel = editor.getBoundingClientRect();
  const panelFits = panel.height <= height;
  if (!reveal && (!panelFits || panel.bottom >= bottom - 1)) return;

  const target = panelFits || !focused ? panel : draft.getBoundingClientRect();
  const distance =
    scrollArea && panelFits ? panel.bottom - bottom : nearestVisibleDistance(target, top, bottom, focused);
  const scrollTop = scrollArea?.scrollTop ?? window.scrollY;
  if (bounds) {
    flow.style.removeProperty(SCROLL_ROOM);
    content.style.setProperty(SCROLL_ROOM, `${bounds.bottom - bottom}px`);
  } else {
    content.style.removeProperty(SCROLL_ROOM);
    const room = window.innerHeight - viewportBottom;
    if (room > 0 && focused) flow.style.setProperty(SCROLL_ROOM, `${room + DRAFT_CLEARANCE}px`);
    else flow.style.removeProperty(SCROLL_ROOM);
  }
  const paused = editor.closest('[inert]') !== null;
  if (!paused && Math.abs(distance) > 1)
    (scrollArea ?? window).scrollTo({ top: scrollTop + distance, behavior: 'instant' });
}

function visibleContentEdges(
  content: HTMLElement,
  bounds: DOMRect | undefined,
  viewportTop: number,
  viewportBottom: number,
) {
  if (bounds && followsSoftwareKeyboard(content)) return { top: bounds.top, bottom: bounds.bottom };
  return {
    top: Math.max(bounds?.top ?? 0, viewportTop),
    bottom: Math.min(bounds?.bottom ?? viewportBottom, viewportBottom),
  };
}

function nearestVisibleDistance(target: DOMRect, top: number, bottom: number, focused: boolean) {
  if (target.height > bottom - top) {
    return focused && target.top < bottom && target.bottom > top ? 0 : target.top - top;
  }
  return target.top < top ? target.top - top : Math.max(0, target.bottom - bottom);
}
