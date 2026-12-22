export function watchSizes(elements: Iterable<Element>, onChange: () => void) {
  let nextFrame = 0;
  // WebKit reports a ResizeObserver loop when the re-render this starts resizes an element in the same frame.
  const sizeChanges = new ResizeObserver(() => {
    cancelAnimationFrame(nextFrame);
    nextFrame = requestAnimationFrame(onChange);
  });
  for (const element of elements) sizeChanges.observe(element);
  return () => {
    cancelAnimationFrame(nextFrame);
    sizeChanges.disconnect();
  };
}
