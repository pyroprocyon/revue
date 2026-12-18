import { pageModule } from '../../../shared/navigation/usePageModule';
import { DeckActionLoading } from '../../../shared/ui/DeckActionModal';
import type { SavedReviewerActionsProps } from './SavedReviewerActions';

const { usePageModule: useReviewerActions } = pageModule(() =>
  import('./SavedReviewerActions').then(({ SavedReviewerActions }) => SavedReviewerActions),
);

export function DeferredSavedReviewerActions(props: SavedReviewerActionsProps) {
  const actions = useReviewerActions();
  if (actions && 'component' in actions) return <actions.component {...props} />;
  return (
    <DeckActionLoading
      title={props.reviewer?.title ?? 'Select reviewers'}
      message={actions ? 'Reviewer actions couldn’t load. Reload Revue and try again.' : 'Loading reviewer actions…'}
      onClose={props.onClose}
      saved
    />
  );
}
