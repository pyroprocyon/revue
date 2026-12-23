import { useState } from 'react';
import type { CodeLimit } from '../application/account';
import { deadlineAfter } from '../application/retryDeadline';
import { useRetryWait } from './useRetryWait';

const PAUSE_AFTER_A_CODE_MS = 60_000;

export function useNextCode() {
  const [limit, setLimit] = useState<CodeLimit | null>(null);
  const { waitLabel, shortWaitLabel, startWait } = useRetryWait();

  function limitCodes(next: CodeLimit) {
    setLimit(next);
    startWait(next.retryDeadline);
  }

  return {
    limit: waitLabel ? limit : null,
    waitLabel,
    shortWaitLabel,
    limitCodes,
    pauseAfterSending: () => limitCodes({ outcome: 'code-pause', retryDeadline: deadlineAfter(PAUSE_AFTER_A_CODE_MS) }),
  };
}

export type NextCode = ReturnType<typeof useNextCode>;
