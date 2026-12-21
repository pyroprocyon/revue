import { useCallback, useEffect, useState } from 'react';
import type { AccountRetryDeadline } from '../application/account';

const RETRY_UNITS = [
  { name: 'day', milliseconds: 86_400_000 },
  { name: 'hour', milliseconds: 3_600_000 },
  { name: 'minute', milliseconds: 60_000 },
];
const RETRY_SECOND = { name: 'second', milliseconds: 1000 };

function waitUntil(deadline: AccountRetryDeadline | null) {
  if (deadline === null) return null;
  const remainingMs = Math.min(deadline.elapsed - performance.now(), deadline.wall - Date.now());
  if (remainingMs <= 0) return null;
  const unit = RETRY_UNITS.find(({ milliseconds }) => remainingMs > 2 * milliseconds) ?? RETRY_SECOND;
  const amount = Math.ceil(remainingMs / unit.milliseconds);
  return {
    deadline,
    label: `${amount}\u00a0${unit.name}${amount === 1 ? '' : 's'}`,
    updateAfterMs: Math.ceil(remainingMs - (amount - 1) * unit.milliseconds),
  };
}

/** The label is undefined once the wait is over. */
export function useRetryWait() {
  const [retryWait, setRetryWait] = useState<ReturnType<typeof waitUntil>>(null);
  const retryDeadline = retryWait?.deadline ?? null;
  useEffect(() => {
    if (retryDeadline === null) return;
    let timer: number | undefined;
    const updateCountdown = () => {
      window.clearTimeout(timer);
      const wait = waitUntil(retryDeadline);
      setRetryWait(wait);
      if (wait) timer = window.setTimeout(updateCountdown, wait.updateAfterMs);
    };
    document.addEventListener('visibilitychange', updateCountdown);
    window.addEventListener('focus', updateCountdown);
    window.addEventListener('pageshow', updateCountdown);
    updateCountdown();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', updateCountdown);
      window.removeEventListener('focus', updateCountdown);
      window.removeEventListener('pageshow', updateCountdown);
    };
  }, [retryDeadline]);
  const startWait = useCallback((deadline: AccountRetryDeadline | null) => setRetryWait(waitUntil(deadline)), []);
  return { waitLabel: retryWait?.label, startWait };
}
