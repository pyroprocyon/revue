import { useLayoutEffect, type RefObject } from 'react';

export function useActionFrame(ref: RefObject<HTMLElement | null>, enabled = true, edgeActions?: string) {
  useLayoutEffect(() => {
    const frame = ref.current;
    if (!enabled || !frame) return;

    const fit = () => {
      const style = getComputedStyle(frame);
      if (style.getPropertyValue('--fit-action-frame').trim() !== '1') return;
      const inset = Number.parseFloat(style.borderLeftWidth) + Number.parseFloat(style.paddingLeft);
      const bounds = frame.getBoundingClientRect();
      const actions = [...frame.querySelectorAll(edgeActions ?? 'button, a, label:has(> input[type="radio"])')].map(
        (action) => action.getBoundingClientRect(),
      );
      const visibleActions = actions.filter(({ width, height }) => width > 0 && height > 0);
      const corners = [
        ['left', 'top'],
        ['right', 'top'],
        ['right', 'bottom'],
        ['left', 'bottom'],
      ] as const;
      let radius = Infinity;
      for (const [inline, block] of corners) {
        for (const action of visibleActions) {
          const horizontal = Math.abs(action[inline] - bounds[inline]);
          const vertical = Math.abs(action[block] - bounds[block]);
          if (Math.abs(horizontal - vertical) < 1 && (edgeActions || Math.abs(horizontal - inset) < 1)) {
            radius = Math.min(radius, Math.min(action.width, action.height) / 2 + horizontal);
          }
        }
      }
      const value = Number.isFinite(radius) ? `${radius}px` : 'var(--radius-card)';
      if (frame.style.getPropertyValue('--action-frame-radius') !== value) {
        frame.style.setProperty('--action-frame-radius', value);
      }
    };

    fit();
    const sizeObserver = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    sizeObserver?.observe(frame);
    for (const row of frame.children) sizeObserver?.observe(row);
    const contentObserver = new MutationObserver(fit);
    contentObserver.observe(frame, { childList: true, subtree: true });
    return () => {
      sizeObserver?.disconnect();
      contentObserver.disconnect();
    };
  }, [edgeActions, enabled, ref]);
}
