import { pageModule } from '../../../shared/navigation/usePageModule';
import { DeckActionLoading } from '../../../shared/ui/DeckActionModal';
import type { DeckActionsDialogProps } from './DeckActionsDialog';

const { usePageModule: useDeckActions } = pageModule(() =>
  import('./DeckActionsDialog').then(({ DeckActionsDialog }) => DeckActionsDialog),
);

export function DeferredDeckActions(props: DeckActionsDialogProps) {
  const actions = useDeckActions();
  if (actions && 'component' in actions) return <actions.component {...props} />;
  return (
    <DeckActionLoading
      title={props.deck?.title ?? 'Select decks'}
      message={actions ? 'Deck actions couldn’t load. Reload Revue and try again.' : 'Loading deck actions…'}
      onClose={props.onClose}
    />
  );
}
