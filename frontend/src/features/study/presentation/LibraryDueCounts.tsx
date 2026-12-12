import { useMemo, type ReactNode } from 'react';
import { DueCountsContext } from '../../../shared/product/dueCounts';
import { useTodayQueue } from './ReviewProvider';

export function LibraryDueCounts({ children }: Readonly<{ children: ReactNode }>) {
  const { data, isPending } = useTodayQueue();
  const value = useMemo(
    () => ({ counts: new Map((data?.topics ?? []).map((topic) => [topic.id, topic.dueCards])), settled: !isPending }),
    [data, isPending],
  );
  return <DueCountsContext value={value}>{children}</DueCountsContext>;
}
