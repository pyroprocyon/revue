export function observeTouchPointer(connect: () => () => void, onPointerLost?: () => void) {
  const pointer = window.matchMedia?.('(pointer: coarse)');
  if (!pointer) return;
  let disconnect: (() => void) | undefined;

  const synchronize = () => {
    if (pointer.matches) disconnect ??= connect();
    else if (disconnect) {
      disconnect();
      disconnect = undefined;
      onPointerLost?.();
    }
  };

  pointer.addEventListener('change', synchronize);
  synchronize();
  return () => {
    pointer.removeEventListener('change', synchronize);
    disconnect?.();
  };
}
