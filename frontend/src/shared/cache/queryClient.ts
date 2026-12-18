import { QueryClient, type DefaultOptions, type Query } from '@tanstack/react-query';
import { lastWriteTime } from '../http/lastWrite';

const RETURN_WINDOW_MS = 30_000;

function outdatedOnReturn(query: Query) {
  return query.isStaleByTime(RETURN_WINDOW_MS) || query.state.dataUpdatedAt < lastWriteTime();
}

/**
 * Phones hide and show the page on every switch to another app and back, and a brief switch should cost no reads.
 * An answer older than a write from any tab of this browser is reread on the return, unless its query keeps answers
 * longer.
 */
export function createQueryClient(queries: DefaultOptions['queries'] = {}) {
  return new QueryClient({
    defaultOptions: {
      queries: { refetchOnWindowFocus: outdatedOnReturn, ...queries },
      // Offline, a write would otherwise wait for the connection, which leaves its form saving with no way out.
      mutations: { networkMode: 'always' },
    },
  });
}
