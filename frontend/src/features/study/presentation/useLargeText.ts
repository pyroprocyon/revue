import { useLayoutEffect, useState, type RefObject } from 'react';
import { watchSizes } from '../../../shared/ui/watchSizes';

/** At 150% text, labels stop fitting beside a drawing. */
const LARGE_TEXT_PX = 24;

/** Reading the text size while Today renders forced an extra layout, so it starts from the last known answer. */
let lastLargeText = false;

/** Watches an element with text in it, because the page itself can keep its size when the text grows. */
export function useLargeText(text: RefObject<HTMLElement | null>) {
  const [largeText, setLargeText] = useState(lastLargeText);
  useLayoutEffect(() => {
    const measure = () => {
      lastLargeText = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) >= LARGE_TEXT_PX;
      setLargeText(lastLargeText);
    };
    measure();
    return watchSizes(text.current ? [text.current] : [], measure);
  }, [text]);
  return largeText;
}
