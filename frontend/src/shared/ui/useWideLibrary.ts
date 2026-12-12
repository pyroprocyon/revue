import { useSyncExternalStore } from 'react';

const WIDE_LIBRARY = '(min-width: 40rem)';

function subscribe(onChange: () => void) {
  const query = window.matchMedia?.(WIDE_LIBRARY);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}

export function useWideLibrary() {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia?.(WIDE_LIBRARY).matches ?? false,
    () => false,
  );
}
