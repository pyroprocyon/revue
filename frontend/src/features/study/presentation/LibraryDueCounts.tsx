import { useMemo, type ReactNode } from 'react';
import { DueCountsContext } from '../../../shared/product/dueCounts';
import { useRecentTodayQueue } from './ReviewProvider';

export function LibraryDueCounts({ children }: Readonly<{ children: ReactNode }>) {
  const { data, isPending } = useRecentTodayQueue();
  const value = useMemo(
    () => ({ counts: new Map((data?.topics ?? []).map((topic) => [topic.id, topic.dueCards])), settled: !isPending }),
    [data, isPending],
  );
  return <DueCountsContext value={value}>{children}</DueCountsContext>;
}
