import { pageModule } from '../../../shared/navigation/usePageModule';
import { DeckActionLoading } from '../../../shared/ui/DeckActionModal';
import type { CardActionsProps } from './CardActionsDialog';

const { usePageModule: useCardActions, preload } = pageModule(
  () => import('./CardActionsDialog').then((module) => module.default),
  { retryOnError: true },
);

/** A hold lasts long enough to load its menu. A failed load is reported when the menu opens. */
export const preloadCardActions = () => preload().catch(() => undefined);

export function DeferredCardActions(props: CardActionsProps) {
  const actions = useCardActions();
  if (actions && 'component' in actions) return <actions.component {...props} />;
  return (
    <DeckActionLoading
      title="Card actions"
      message={actions ? 'Card actions couldn’t load.' : 'Loading card actions…'}
      onClose={props.onClose}
      help={actions ? 'Close and reopen to try again.' : undefined}
      wrapTitle={false}
    />
  );
}
