import { useLayoutEffect, useState } from 'react';

export function useMeasuredHeight() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => setHeight(element.getBoundingClientRect().height);
    measure();
    let nextFrame = 0;
    // WebKit reports a ResizeObserver loop when the re-render this starts resizes the element in the same frame.
    const sizeChanges = new ResizeObserver(() => {
      cancelAnimationFrame(nextFrame);
      nextFrame = requestAnimationFrame(measure);
    });
    sizeChanges.observe(element);
    return () => {
      cancelAnimationFrame(nextFrame);
      sizeChanges.disconnect();
      setHeight(null);
    };
  }, [element]);
  return [setElement, height, element] as const;
}
