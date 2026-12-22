import { useLayoutEffect, useState } from 'react';
import { watchSizes } from '../../../shared/ui/watchSizes';

export function useMeasuredHeight() {
  const [element, setElement] = useState<HTMLElement | null>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    if (!element) return;
    const measure = () => setHeight(element.getBoundingClientRect().height);
    measure();
    const stopWatching = watchSizes([element], measure);
    return () => {
      stopWatching();
      setHeight(null);
    };
  }, [element]);
  return [setElement, height, element] as const;
}
