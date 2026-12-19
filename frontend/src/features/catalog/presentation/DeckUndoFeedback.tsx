import { useQuery } from '@tanstack/react-query';
import { useSyncExternalStore } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { useDeckGateway } from './DeckProvider';
import { hasDeckUndoRecovery, onUndoHintChange } from './deckUndoHint';

const { usePageModule: useUndoNotices } = pageModule(() =>
  import('./DeckUndoNotices').then(({ DeckUndoNotices }) => DeckUndoNotices),
);

export function DeckUndoFeedback({ username }: Readonly<{ username: string }>) {
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const gateway = useDeckGateway();
  const { data: hasReceipt } = useQuery({
    queryKey: deckKeys.list(username),
    queryFn: ({ signal }) => gateway.list(username, signal),
    enabled: false,
    select: ({ undoableDeletions }) => undoableDeletions.length > 0,
  });
  const hasHint = useSyncExternalStore(onUndoHintChange, hasDeckUndoRecovery);
  const hasRecovery = hasHint || hasReceipt === true;
  const result = useUndoNotices(hasRecovery);
  const failed = hasRecovery && result !== undefined && 'error' in result;
  useToastFeedback('warning', failed && pathname !== RECENTLY_DELETED_PATH ? 'Couldn’t load Undo.' : null, {
    detail: 'Check Recently deleted.',
    keepVisible: true,
    action: {
      label: 'Open',
      run: () => void navigate(RECENTLY_DELETED_PATH),
    },
  });
  if (!result || 'error' in result) return null;
  const UndoNotices = result.component;
  return <UndoNotices username={username} />;
}
