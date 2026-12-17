import { useEffect, useState, type RefObject } from 'react';
import { observeTouchPointer } from './observeTouchPointer';
import { isTextEntryField, MIN_SOFTWARE_KEYBOARD_HEIGHT } from './textEntryField';

type VisibleArea = { top: number; height: number };

// A screen that follows the keyboard already ends above it. It moves a frame after the visual viewport pans, so
// fields inside it are measured against the screen, never its old position against the new viewport.
export function followsSoftwareKeyboard(element: Element) {
  const screen = element.closest('[data-keyboard-open]');
  return screen !== null && getComputedStyle(screen).position === 'fixed';
}

// iOS 26 can keep reporting the keyboard's shrunken visual viewport after the text field loses focus. Without a
// focused field, only pinch zoom makes the visible area differ from the layout viewport.
export function visibleViewportEdges(textFieldFocused: boolean) {
  const viewport = window.visualViewport;
  if (!viewport || (!textFieldFocused && viewport.scale === 1)) return { top: 0, bottom: window.innerHeight };
  return { top: viewport.offsetTop, bottom: viewport.offsetTop + viewport.height };
}

// iOS keeps the layout viewport at full height while its keyboard is open and only shrinks and pans the visual
// viewport. A fixed layout follows this area to stay between the top of the screen and the keyboard. After the
// keyboard closes, iOS 26 can keep reporting the shrunken visual viewport, so leaving the text field ends the
// keyboard layout without waiting for the viewport to recover.
export function useSoftwareKeyboard(scope: RefObject<HTMLElement | null>) {
  const [keyboard, setKeyboard] = useState<VisibleArea | null>(null);

  useEffect(() => {
    if (!scope.current) return;
    return observeSoftwareKeyboard(scope.current, (area) =>
      setKeyboard((current) => (current?.top === area?.top && current?.height === area?.height ? current : area)),
    );
  }, [scope]);

  return keyboard;
}

export function useSoftwareKeyboardOpen(scope: RefObject<HTMLElement | null>) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!scope.current) return;
    return observeSoftwareKeyboard(scope.current, (area) => setOpen(area !== null));
  }, [scope]);

  return open;
}

function observeSoftwareKeyboard(element: HTMLElement, report: (area: VisibleArea | null) => void) {
  const viewport = window.visualViewport;
  let fullHeight = window.innerHeight;
  let width = window.innerWidth;

  return observeTouchPointer(
    () => {
      let frame: number | undefined;
      const fixedOrigin = fixedOriginMarker();

      const measure = () => {
        frame = undefined;
        const layoutHeight = window.innerHeight;
        if (width !== window.innerWidth) {
          width = window.innerWidth;
          fullHeight = layoutHeight;
        }
        const focused = document.activeElement;
        if (!isTextEntryField(focused) || !element.contains(focused)) {
          fullHeight = layoutHeight;
          report(null);
          return;
        }
        fullHeight = Math.max(fullHeight, layoutHeight);
        const height = viewport?.height ?? layoutHeight;
        if (fullHeight - height * (viewport?.scale ?? 1) < MIN_SOFTWARE_KEYBOARD_HEIGHT) {
          report(null);
          return;
        }
        const top = Math.max(viewport?.offsetTop ?? 0, -fixedOrigin.getBoundingClientRect().top);
        report({ top, height });
      };
      const scheduleMeasure = () => {
        frame ??= requestAnimationFrame(measure);
      };

      scheduleMeasure();
      window.addEventListener('resize', scheduleMeasure);
      window.addEventListener('scroll', scheduleMeasure, { passive: true });
      element.addEventListener('focusin', scheduleMeasure);
      element.addEventListener('focusout', scheduleMeasure);
      viewport?.addEventListener('resize', scheduleMeasure);
      viewport?.addEventListener('scroll', scheduleMeasure);
      return () => {
        if (frame !== undefined) cancelAnimationFrame(frame);
        fixedOrigin.remove();
        window.removeEventListener('resize', scheduleMeasure);
        window.removeEventListener('scroll', scheduleMeasure);
        element.removeEventListener('focusin', scheduleMeasure);
        element.removeEventListener('focusout', scheduleMeasure);
        viewport?.removeEventListener('resize', scheduleMeasure);
        viewport?.removeEventListener('scroll', scheduleMeasure);
      };
    },
    () => report(null),
  );
}

// Safari reports the visual viewport's new offset up to 300 ms after it scrolls the page for the keyboard, while a
// fixed element's client position already shows that scroll.
function fixedOriginMarker() {
  const marker = document.createElement('div');
  marker.setAttribute('aria-hidden', 'true');
  marker.style.cssText = 'position: fixed; top: 0; left: 0; width: 0; height: 0; visibility: hidden';
  document.body.append(marker);
  return marker;
}
