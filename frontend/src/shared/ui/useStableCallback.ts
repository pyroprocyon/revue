import { useCallback, useLayoutEffect, useRef } from 'react';

/** Keeps one function identity for memoized children while always calling the latest version. */
export function useStableCallback<Args extends unknown[]>(callback: (...args: Args) => void) {
  const latest = useRef(callback);
  useLayoutEffect(() => {
    latest.current = callback;
  });
  return useCallback((...args: Args) => latest.current(...args), []);
}
