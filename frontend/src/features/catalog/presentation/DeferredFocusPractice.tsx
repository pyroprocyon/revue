import { pageModule } from '../../../shared/navigation/usePageModule';
import { DeckActionLoading } from '../../../shared/ui/DeckActionModal';
import type { FocusPracticeProps } from './FocusPracticeDialog';

const { usePageModule: useFocusPractice } = pageModule(
  () => import('./FocusPracticeDialog').then((module) => module.default),
  { retryOnError: true },
);

type DeferredFocusPracticeProps = Omit<FocusPracticeProps, 'suggestions'> &
  Readonly<{ suggestions: FocusPracticeProps['suggestions'] | undefined }>;

export function DeferredFocusPractice({ suggestions, ...props }: DeferredFocusPracticeProps) {
  const dialog = useFocusPractice();
  if (dialog && 'component' in dialog && suggestions) return <dialog.component {...props} suggestions={suggestions} />;
  const failed = dialog ? 'error' in dialog : false;
  return (
    <DeckActionLoading
      title="Focus practice"
      message={failed ? 'Focus practice couldn’t load.' : 'Loading focus practice…'}
      onClose={props.onClose}
      help={failed ? 'Close and reopen to try again.' : undefined}
      wrapTitle={false}
    />
  );
}
