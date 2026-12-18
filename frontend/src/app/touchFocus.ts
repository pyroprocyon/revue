export function watchTouchFocus() {
  const root = document.documentElement;
  const { dataset } = root;
  root.toggleAttribute('data-touch-focus', matchMedia('(pointer: coarse)').matches);
  // Safari on iOS before 18.3 also closes an open popover on an outside tap only while the page listens for
  // pointerdown (https://webkit.org/b/267688).
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch' || event.pointerType === 'pen') dataset.touchFocus ??= '';
      else delete dataset.touchFocus;
    },
    { capture: true, passive: true },
  );
  document.addEventListener(
    'keydown',
    (event) => {
      if (dataset.touchFocus === undefined || event.isComposing) return;
      const target = event.target;
      const editingText =
        target instanceof HTMLElement &&
        (target.isContentEditable || target.matches('input:not([type=radio], [type=checkbox], [type=date]), textarea'));
      if (!editingText || event.key === 'Tab' || event.key === 'Escape') delete dataset.touchFocus;
    },
    true,
  );
}
