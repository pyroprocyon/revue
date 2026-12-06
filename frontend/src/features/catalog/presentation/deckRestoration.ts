import type { QueryClient } from '@tanstack/react-query';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import type { Deck, DeckList } from '../application/decks';
import { refreshDeckQueries, type RecoveryRestoreOptions } from './useDecks';

export function deckRestorationTitle(count: number) {
  return count === 1 ? 'Deck restored.' : `${count} decks restored.`;
}

export async function applyRestoration(
  client: QueryClient,
  username: string,
  requestId: string,
  restored: Deck[],
  session: string,
  options?: RecoveryRestoreOptions,
) {
  const queryKey = deckKeys.list(username);
  await client.cancelQueries({ queryKey });
  if (sessionSnapshot() !== session) return;
  client.setQueryData<DeckList>(queryKey, (previous) => {
    if (!previous) return previous;
    const selected = options?.ids && new Set(options.ids);
    const undoableDeletions = previous.undoableDeletions.flatMap((item) => {
      if (item.requestId !== requestId) return [item];
      const deckIds = selected ? item.deckIds.filter((id) => !selected.has(id)) : [];
      if (!deckIds.length) return [];
      const firstTitle = deckIds[0] === item.deckIds[0] ? item.firstTitle : null;
      return [{ ...item, deckIds, firstTitle }];
    });
    const hidden = new Set(undoableDeletions.flatMap((item) => item.deckIds));
    const items = previous.items && new Map(previous.items.map((item) => [item.id, item]));
    for (const item of restored) {
      if (!hidden.has(item.id)) items?.set(item.id, item);
    }
    return {
      items: items && [...items.values()].sort((a, b) => a.id.length - b.id.length || a.id.localeCompare(b.id)),
      undoableDeletions,
    };
  });
  const listRefresh = client.invalidateQueries({ queryKey: deckKeys.recentlyDeleted(username), exact: true });
  await refreshDeckQueries(client, username);
  if (options?.waitForList) await listRefresh;
}
