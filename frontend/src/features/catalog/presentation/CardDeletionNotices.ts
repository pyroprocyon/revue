import type { QueryClient } from '@tanstack/react-query';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { toast } from '../../../shared/ui/toast';
import { DELETION_TOAST_MS, DeckFailure, type CardDeletion, type DeckGateway } from '../application/decks';
import { restoreDeletedCards, type RecoveryRestoreOptions } from './useDecks';

export function cardRestorationNotice(cardCount: number): { tone: 'success' | 'warning'; title: string } {
  if (cardCount === 0) return { tone: 'warning', title: 'Those cards are unavailable.' };
  return { tone: 'success', title: cardCount === 1 ? 'Card restored.' : `${cardCount} cards restored.` };
}

export function showCardDeletionToast(
  client: QueryClient,
  gateway: DeckGateway,
  username: string,
  deletion: CardDeletion,
  openRecentlyDeleted: () => void,
  recovery?: RecoveryRestoreOptions,
) {
  const now = Date.now();
  const session = sessionSnapshot();
  const { deckId, requestId, cardCount } = deletion;
  const label = cardCount === 1 ? 'Card' : `${cardCount} cards`;
  void client.invalidateQueries({ queryKey: deckKeys.recentlyDeleted(username) });
  if (deletion.restored || deletion.expiresAt <= now) return;
  const notice = toast.show({
    tone: 'success',
    title: `${label} deleted.`,
    deadlineAt: Math.min(deletion.expiresAt, now + DELETION_TOAST_MS),
    keepVisible: true,
    action: { label: 'Undo', run: restore, prominent: true },
  });
  return notice.dismiss;

  async function restore() {
    if (sessionSnapshot() !== session) return;
    notice.update({ tone: 'pending', title: cardCount === 1 ? 'Restoring card…' : 'Restoring cards…' });
    try {
      const restored = await restoreDeletedCards(client, gateway, username, deckId, requestId, recovery);
      if (!restored) {
        notice.dismiss();
        return;
      }
      const result = cardRestorationNotice(restored.cardCount);
      if (result.tone === 'warning') showFailure(result.title);
      else notice.update(result);
    } catch (error) {
      if (sessionSnapshot() !== session) {
        notice.dismiss();
        return;
      }
      const expired = error instanceof DeckFailure && error.reason === 'undo-expired';
      showFailure(expired ? 'The Undo window has ended.' : 'Couldn’t confirm the restore.');
    }
  }

  function showFailure(title: string) {
    notice.update({
      tone: 'warning',
      title,
      detail: 'Check Recently deleted.',
      keepVisible: true,
      action: { label: 'Open', run: openRecentlyDeleted },
    });
  }
}
