import type { QueryClient } from '@tanstack/react-query';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import type { Deck, DeckList } from '../application/decks';
import { refreshDeckQueries } from './useDecks';

export function deckRestorationTitle(count: number) {
  return count === 1 ? 'Deck restored.' : `${count} decks restored.`;
}

export async function applyRestoration(
  client: QueryClient,
  username: string,
  requestId: string,
  restored: Deck[],
  session: string,
) {
  const queryKey = deckKeys.list(username);
  await client.cancelQueries({ queryKey });
  if (sessionSnapshot() !== session) return;
  client.setQueryData<DeckList>(queryKey, (previous) => {
    if (!previous) return previous;
    const undoableDeletions = previous.undoableDeletions.filter((item) => item.requestId !== requestId);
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
  void client.invalidateQueries({ queryKey: deckKeys.recentlyDeleted(username) });
  await refreshDeckQueries(client, username);
}
