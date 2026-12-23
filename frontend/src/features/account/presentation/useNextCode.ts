import { useState } from 'react';
import type { CodeLimit } from '../application/account';
import { deadlineAfter } from '../application/retryDeadline';
import { useRetryWait } from './useRetryWait';

export const PAUSE_AFTER_A_CODE_MS = 60_000;

export function useNextCode(initialLimit: CodeLimit | null = null) {
  const [limit, setLimit] = useState(initialLimit);
  const { waitLabel, shortWaitLabel, startWait } = useRetryWait(initialLimit?.retryDeadline);

  function limitCodes(next: CodeLimit) {
    setLimit(next);
    startWait(next.retryDeadline);
  }

  return {
    limit: waitLabel ? limit : null,
    waitLabel,
    shortWaitLabel,
    limitCodes,
    pauseAfterSending: () => limitCodes(codePause(PAUSE_AFTER_A_CODE_MS)),
  };
}

export function codePause(milliseconds: number): CodeLimit {
  return { outcome: 'code-pause', retryDeadline: deadlineAfter(milliseconds) };
}

export type NextCode = ReturnType<typeof useNextCode>;
