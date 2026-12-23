import { useLayoutEffect, type RefObject } from 'react';

export function useKeyboardScroll(area: RefObject<HTMLElement | null>, content: unknown) {
  useLayoutEffect(() => {
    const element = area.current;
    if (!element) return;
    const updateKeyboardAccess = () => {
      if (element.scrollHeight > element.clientHeight) element.setAttribute('tabindex', '0');
      else element.removeAttribute('tabindex');
    };

    updateKeyboardAccess();
    const resize = new ResizeObserver(updateKeyboardAccess);
    resize.observe(element);
    return () => resize.disconnect();
  }, [area, content]);
}
