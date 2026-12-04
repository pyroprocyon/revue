import { isTextEntryField, MIN_SOFTWARE_KEYBOARD_HEIGHT } from '../shared/ui/textEntryField';

const SETTLE_DELAY_MS = 150;
// Waits past the keyboard's hide animation, because iOS 26 may never report the larger viewport afterward.
const KEYBOARD_HIDE_DELAY_MS = 500;

// After its keyboard closes, iOS 26 can leave the layout viewport out of step with the visible area (WebKit bug
// 297779). Fixed and sticky bars, such as the phone navigation, then sit off the screen edge until the page
// scrolls. Scrolling one pixel and back at the visible position makes WebKit place the layout viewport again.
export function watchKeyboardDismissal() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  let keyboardWasOpen = false;
  let settle: number | undefined;

  const realignAfter = (delay: number) => {
    window.clearTimeout(settle);
    settle = window.setTimeout(() => {
      if (isTextEntryField(document.activeElement)) return;
      keyboardWasOpen = false;
      if (layoutViewportDrifted(viewport)) realignLayoutViewport(viewport);
    }, delay);
  };

  viewport.addEventListener('resize', () => {
    const shrunk = window.innerHeight - viewport.height * viewport.scale >= MIN_SOFTWARE_KEYBOARD_HEIGHT;
    if (isTextEntryField(document.activeElement)) {
      if (!shrunk) return;
      window.clearTimeout(settle);
      keyboardWasOpen = true;
    } else if (keyboardWasOpen) {
      realignAfter(shrunk ? KEYBOARD_HIDE_DELAY_MS : SETTLE_DELAY_MS);
    }
  });
  document.addEventListener(
    'focusout',
    () => {
      if (keyboardWasOpen) realignAfter(KEYBOARD_HIDE_DELAY_MS);
    },
    true,
  );
}

function layoutViewportDrifted(viewport: VisualViewport) {
  const shifted = Math.abs(viewport.offsetTop) >= 1;
  const resized = Math.abs(window.innerHeight - viewport.height) >= 1;
  return viewport.scale === 1 && (shifted || resized);
}

function realignLayoutViewport(viewport: VisualViewport) {
  const root = document.scrollingElement;
  const scrollLimit = root ? root.scrollHeight - root.clientHeight : Infinity;
  const needsScrollRoom = root instanceof HTMLElement && scrollLimit <= 0;
  const visibleTop = Math.max(0, Math.min(scrollLimit, Math.round(viewport.pageTop)));
  const minHeight = needsScrollRoom ? root.style.getPropertyValue('min-height') : '';
  const priority = needsScrollRoom ? root.style.getPropertyPriority('min-height') : '';
  if (needsScrollRoom) root.style.setProperty('min-height', `${root.clientHeight + 1}px`);
  try {
    window.scrollTo({ left: 0, top: visibleTop > 0 ? visibleTop - 1 : visibleTop + 1, behavior: 'instant' });
    window.scrollTo({ left: 0, top: visibleTop, behavior: 'instant' });
  } finally {
    if (needsScrollRoom) root.style.setProperty('min-height', minHeight, priority);
  }
}
