import { useLayoutEffect, useState } from 'react';

/** Measured in rem, so enlarged text keeps the narrow phone layout on a tablet-sized screen. */
export function useFitsWidth(minWidthRem: number) {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [fits, setFits] = useState(false);
  const [measured, setMeasured] = useState(false);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = (width: number) => {
      const rem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      setFits(width >= minWidthRem * rem);
      setMeasured(true);
    };
    measure(element.getBoundingClientRect().width);
    const sizeChanges = new ResizeObserver(([entry]) => measure(entry.contentRect.width));
    sizeChanges.observe(element);
    return () => sizeChanges.disconnect();
  }, [element, minWidthRem]);
  return [setElement, fits, measured] as const;
}
