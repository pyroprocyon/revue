import './toast-viewport.css';
import { CircleAlert, CircleCheck, Info, LoaderCircle, TriangleAlert, X } from 'lucide-react';
import { useCallback, useId, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { IconButton } from './IconButton';
import { motionDuration } from './motion';
import type { ToastEntry, ToastMessage } from './toast';

const icons = { success: CircleCheck, info: Info, warning: TriangleAlert, error: CircleAlert, pending: LoaderCircle };
const ENTER_DISTANCE_PX = 20;
const LEAVE_DISTANCE_PX = 12;

export default function ToastViewport({
  entries,
  paused,
}: Readonly<{ entries: readonly ToastEntry[]; paused: boolean }>) {
  const modal = useOpenDialog();
  const parent = toastParent(modal, entries.at(-1)?.message.dialog, paused);
  const viewport = useRef<HTMLDivElement>(null);
  const focusedEntry = useRef(0);
  const claimFocus = useCallback((id: number) => {
    if (focusedEntry.current >= id) return false;
    focusedEntry.current = id;
    return true;
  }, []);
  const focusSuperseded = useCallback((id: number) => focusedEntry.current > id, []);
  useToastPosition(viewport, parent);
  const visible = entries.filter((entry) => toastParent(modal, entry.message.dialog, paused) === parent);
  if (!parent) return null;

  return createPortal(
    <div ref={viewport} className="toast-viewport" data-toast-stack={visible.length > 1 || undefined}>
      {visible.map((entry) => (
        <ToastSurface
          key={entry.id}
          entry={entry}
          parent={parent}
          claimFocus={claimFocus}
          focusSuperseded={focusSuperseded}
        />
      ))}
    </div>,
    parent,
  );
}

function ToastSurface({
  entry,
  parent,
  claimFocus,
  focusSuperseded,
}: Readonly<{
  entry: ToastEntry;
  parent: HTMLElement;
  claimFocus: (id: number) => boolean;
  focusSuperseded: (id: number) => boolean;
}>) {
  const surface = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const dismissButton = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLElement>(null);
  const focusedControl = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const detailId = useId();
  const { expiresAt } = entry;
  const { tone, title, detail, focusTitle, action } = entry.message;
  const Icon = icons[tone];
  const hasAction = action !== undefined;
  useLayoutEffect(() => {
    const element = surface.current;
    if (!parent || !element?.animate) return;
    const fade = element.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: motionDuration('--duration-fade'),
      easing: 'ease-out',
    });
    const slide = prefersReducedMotion()
      ? null
      : element.animate([{ transform: towardNearestEdge(element, ENTER_DISTANCE_PX) }, { transform: 'none' }], {
          duration: motionDuration('--duration-rise'),
          easing: getComputedStyle(element).getPropertyValue('--ease-bouncy').trim() || 'ease-out',
        });
    return () => {
      fade.cancel();
      slide?.cancel();
    };
  }, [entry.id, parent]);
  useLayoutEffect(() => {
    const element = surface.current;
    if (!parent || expiresAt === undefined || !element?.animate) return;
    const leaving = prefersReducedMotion()
      ? { opacity: 0 }
      : { opacity: 0, transform: towardNearestEdge(element, LEAVE_DISTANCE_PX) };
    const leaveMs = motionDuration('--duration-leave');
    const exit = element.animate([{ opacity: 1 }, leaving], {
      duration: leaveMs,
      delay: expiresAt - performance.now() - leaveMs,
      easing: 'ease-in',
      fill: 'forwards',
    });
    return () => exit.cancel();
  }, [expiresAt, parent]);
  useLayoutEffect(() => {
    if (!parent) return;
    const focusedTitle = focusTitle ? titleRef.current : null;
    const displayed = surface.current;
    const dismiss = dismissButton.current;
    const autoFocusTarget = action?.focus ? button.current : focusedTitle;
    if (autoFocusTarget && claimFocus(entry.id)) autoFocusTarget.focus({ preventScroll: true });
    return () => {
      const active = document.activeElement;
      const lastFocused = focusedControl.current;
      const lostFocus = active === document.body && lastFocused && !lastFocused.isConnected;
      if (!displayed?.contains(active) && !lostFocus) return;
      const fallback =
        parent.closest('dialog')?.querySelector<HTMLElement>('[tabindex="-1"]') ??
        document.querySelector<HTMLElement>('main h1') ??
        document.querySelector<HTMLElement>('main');
      queueMicrotask(() => {
        if (focusSuperseded(entry.id)) return;
        const focusDropped = document.activeElement === document.body;
        const sameToast = displayed?.isConnected && displayed.dataset.toastViewport === String(entry.id);
        if (sameToast) {
          if (focusDropped) dismiss?.focus({ preventScroll: true });
        } else if (focusDropped || displayed?.contains(document.activeElement)) {
          fallback?.focus({ preventScroll: true });
        }
      });
    };
  }, [entry.id, hasAction, action?.focus, focusTitle, parent, claimFocus, focusSuperseded]);
  if (!parent) return null;
  const titleProps = {
    id: titleId,
    ref: (element: HTMLElement | null) => {
      titleRef.current = element;
    },
    tabIndex: focusTitle ? -1 : undefined,
    className: 'toast-title',
  };

  return (
    <div
      ref={surface}
      className="revue-toast"
      data-toast-viewport={entry.id}
      data-tone={tone}
      data-prominent-action={action?.prominent || undefined}
      onFocus={(event) => {
        focusedControl.current = event.target;
      }}
      onBlur={(event) => {
        if (event.currentTarget.contains(event.relatedTarget)) return;
        const left = event.target;
        // Chromium sends blur just before it removes a focused button, so wait to see if the button is still there.
        queueMicrotask(() => {
          if (left.isConnected && focusedControl.current === left) focusedControl.current = null;
        });
      }}
    >
      <span className="toast-icon">
        <Icon aria-hidden="true" />
      </span>
      <div className="toast-copy">
        {tone === 'error' ? (
          <p {...titleProps} role="alert">
            {title}
          </p>
        ) : (
          <output {...titleProps}>{title}</output>
        )}
        {detail && (
          <p id={detailId} className="toast-detail">
            {detail}
          </p>
        )}
      </div>
      {action && (
        <button
          ref={button}
          type="button"
          className="toast-action pressable"
          aria-describedby={detail ? `${titleId} ${detailId}` : titleId}
          onClick={() => void action.run()}
        >
          <span>{action.label}</span>
        </button>
      )}
      <IconButton
        ref={dismissButton}
        label="Dismiss notification"
        aria-describedby={detail ? `${titleId} ${detailId}` : titleId}
        className="toast-dismiss"
        onClick={() => {
          entry.dismiss();
          entry.message.onUserDismiss?.();
        }}
      >
        <X aria-hidden="true" className="size-[min(1rem,24px)]" />
      </IconButton>
    </div>
  );
}

function prefersReducedMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function towardNearestEdge(element: HTMLElement, distance: number) {
  const { top, bottom } = element.getBoundingClientRect();
  const nearBottom = top + bottom > window.innerHeight;
  return `translateY(${nearBottom ? distance : -distance}px)`;
}

function openDialog() {
  return [...document.querySelectorAll<HTMLDialogElement>('dialog[open]')].at(-1);
}

function useOpenDialog() {
  const [modal, setModal] = useState(openDialog);
  useLayoutEffect(() => {
    const update = () => setModal(openDialog());
    const changes = new MutationObserver(update);
    changes.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] });
    update();
    return () => changes.disconnect();
  }, []);
  return modal;
}

function toastParent(modal: HTMLDialogElement | undefined, dialog: ToastMessage['dialog'], paused: boolean) {
  if (paused) return null;
  if (!modal) return document.body;
  return dialog && modal.classList.contains(dialog) ? modal : null;
}

function useToastPosition(viewport: RefObject<HTMLDivElement | null>, parent: HTMLElement | null) {
  useLayoutEffect(() => {
    const element = viewport.current;
    if (!element) return;
    let frame = 0;
    const cardScreen = parent?.classList.contains('workspace-sheet');
    const phone = window.matchMedia?.('(width < 40rem)');
    const desktop = window.matchMedia?.('(width >= 64rem)');
    const neighbors = new Map<string, HTMLElement | null>();
    const dimensions = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(schedule);

    /** Looks again each time, because the student can open another page, with its own tab bar, while a message shows. */
    const neighbor = (selector: string) => {
      const before = neighbors.get(selector) ?? null;
      const now = document.querySelector<HTMLElement>(selector);
      if (now !== before) {
        if (before) dimensions?.unobserve(before);
        if (now) dimensions?.observe(now);
        neighbors.set(selector, now);
      }
      return now;
    };

    const update = () => {
      const nav = neighbor('.workspace-navigation');
      const heading = neighbor('.workspace-content h1');
      const studyHeader = neighbor('.study-layout .active-review-header');
      const dock = neighbor('.paste-preview-page .paste-actions');
      const bottom = (phone?.matches ?? window.innerWidth < 640) ? bottomInset(cardScreen, nav, dock) : 12;
      const top =
        (desktop?.matches ?? window.innerWidth >= 1024)
          ? 40
          : tabletTop(element.offsetHeight, nav?.getBoundingClientRect(), heading);
      element.style.setProperty('--toast-top', `${top}px`);
      if (studyHeader) {
        const lowestTop = window.innerHeight - element.offsetHeight - 12;
        const studyTop = Math.max(12, Math.min(studyHeader.getBoundingClientRect().bottom + 12, lowestTop));
        element.style.setProperty('--toast-study-top', `${studyTop}px`);
      }
      element.style.setProperty('--toast-bottom', `${bottom}px`);
    };

    function schedule() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }

    const changes = new MutationObserver(schedule);
    changes.observe(document.body, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ['data-typing'],
    });
    dimensions?.observe(element);
    update();
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, { passive: true });
    return () => {
      changes.disconnect();
      dimensions?.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule);
    };
  }, [parent, viewport]);
}

function bottomInset(cardScreen: boolean | undefined, nav: HTMLElement | null, dock: Element | null) {
  if (cardScreen) return 48;
  return window.innerHeight - Math.min(floatingTop(nav), floatingTop(dock)) + 12;
}

function floatingTop(control: Element | null) {
  if (!control) return window.innerHeight;
  const { position } = getComputedStyle(control);
  if (position !== 'fixed' && position !== 'sticky') return window.innerHeight;
  const { top, height } = control.getBoundingClientRect();
  return height > 0 && top > 0 && top < window.innerHeight ? top : window.innerHeight;
}

function tabletTop(height: number, nav: DOMRect | undefined, heading: HTMLElement | null) {
  if (!nav?.height || nav.bottom < 16 || !heading) return 24;
  return nav.bottom + Math.max(8, (heading.getBoundingClientRect().top - nav.bottom - height) / 2);
}
