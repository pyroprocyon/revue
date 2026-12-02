import { pageModule } from '../../../shared/navigation/usePageModule';
import { DeckActionLoading } from './DeckActionModal';
import type { CardActionsProps } from './CardActionsDialog';

const { usePageModule: useCardActions } = pageModule(
  () => import('./CardActionsDialog').then((module) => module.default),
  { retryOnError: true },
);

export function DeferredCardActions(props: CardActionsProps) {
  const actions = useCardActions();
  if (actions && 'component' in actions) return <actions.component {...props} />;
  return (
    <DeckActionLoading
      title={props.opening.confirmDelete ? 'Delete card?' : 'Card actions'}
      message={actions ? 'Card actions couldn’t load.' : 'Loading card actions…'}
      onClose={props.onClose}
      help={actions ? 'Close and reopen to try again.' : undefined}
      wrapTitle={false}
    />
  );
}
