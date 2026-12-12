import { createContext, use } from 'react';

type DueCounts = { readonly counts: ReadonlyMap<string, number>; readonly settled: boolean };

export const DueCountsContext = createContext<DueCounts>({ counts: new Map(), settled: true });

export function useDueCounts() {
  return use(DueCountsContext);
}

export function useDueCount(topic: string | undefined) {
  const { counts } = useDueCounts();
  return topic ? (counts.get(topic) ?? 0) : 0;
}
