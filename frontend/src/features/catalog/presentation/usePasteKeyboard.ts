import { useEffect, useState, type RefObject } from 'react';
import { observeTouchPointer } from '../../../shared/ui/observeTouchPointer';

const MIN_SOFTWARE_KEYBOARD_HEIGHT = 120;

export function usePasteKeyboard(editor: RefObject<HTMLElement | null>) {
  const [keyboard, setKeyboard] = useState<{ top: number; height: number } | null>(null);

  useEffect(() => {
    const card = editor.current;
    if (!card) return;
    const viewport = window.visualViewport;
    let fullHeight = window.innerHeight;
    let width = window.innerWidth;

    return observeTouchPointer(
      () => {
        let pinned = false;
        let frame: number | undefined;

        const measure = () => {
          frame = undefined;
          const layoutHeight = window.innerHeight;
          if (width !== window.innerWidth) {
            width = window.innerWidth;
            fullHeight = layoutHeight;
          }
          const focused = document.activeElement;
          const hasTextFocus = focused instanceof HTMLTextAreaElement && card.contains(focused);
          fullHeight = pinned || hasTextFocus ? Math.max(fullHeight, layoutHeight) : layoutHeight;
          const height = viewport?.height ?? layoutHeight;
          const reduction = fullHeight - height * (viewport?.scale ?? 1);
          if (reduction < MIN_SOFTWARE_KEYBOARD_HEIGHT || (!hasTextFocus && !pinned)) {
            if (pinned) setKeyboard(null);
            pinned = false;
            return;
          }
          pinned = true;
          const top = viewport?.offsetTop ?? 0;
          setKeyboard((current) => (current?.top === top && current.height === height ? current : { top, height }));
        };
        const scheduleMeasure = () => {
          frame ??= requestAnimationFrame(measure);
        };

        scheduleMeasure();
        window.addEventListener('resize', scheduleMeasure);
        card.addEventListener('focusin', scheduleMeasure);
        viewport?.addEventListener('resize', scheduleMeasure);
        viewport?.addEventListener('scroll', scheduleMeasure);
        return () => {
          if (frame !== undefined) cancelAnimationFrame(frame);
          window.removeEventListener('resize', scheduleMeasure);
          card.removeEventListener('focusin', scheduleMeasure);
          viewport?.removeEventListener('resize', scheduleMeasure);
          viewport?.removeEventListener('scroll', scheduleMeasure);
        };
      },
      () => setKeyboard(null),
    );
  }, [editor]);

  return keyboard;
}
