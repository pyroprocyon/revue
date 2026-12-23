import type { AccountRetryDeadline } from './account';

export function deadlineAfter(milliseconds: number): AccountRetryDeadline {
  return {
    elapsed: Math.min(performance.now() + milliseconds, Number.MAX_SAFE_INTEGER),
    wall: Math.min(Date.now() + milliseconds, Number.MAX_SAFE_INTEGER),
  };
}
