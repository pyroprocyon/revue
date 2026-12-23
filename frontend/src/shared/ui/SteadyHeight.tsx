import { useCallback, type ReactNode } from 'react';

/**
 * Stays as tall as its content was at the last finished layout, so a swap inside it can't make the page briefly
 * shorter and cut the scroll position. WebKit first lays out a swap inside a container query without the new content,
 * and Chromium lays out the page as soon as the focused button is removed.
 */
export function SteadyHeight({ children }: Readonly<{ children: ReactNode }>) {
  const holdContentHeight = useCallback((content: HTMLDivElement | null) => {
    const frame = content?.parentElement;
    if (!content || !frame) return;
    const contentSize = new ResizeObserver(([entry]) => {
      frame.style.minHeight = `${entry.contentRect.height}px`;
    });
    contentSize.observe(content);
    return () => contentSize.disconnect();
  }, []);
  return (
    <div>
      <div ref={holdContentHeight}>{children}</div>
    </div>
  );
}
