import type { ReactNode } from 'react';
import { indigoGlassButton } from './buttonStyles';
import { MessageScreen } from './MessageScreen';
import { ActionRow } from './LayoutParts';

type LoadFailedProps = {
  onRetry: () => void;
  retrying: boolean;
  recoveryAction?: ReactNode;
  retryButtonClassName?: string;
};

export function LoadFailed({
  onRetry,
  retrying,
  recoveryAction,
  retryButtonClassName = indigoGlassButton,
}: Readonly<LoadFailedProps>) {
  const retryButton = (
    <ActionRow>
      <button type="button" onClick={onRetry} disabled={retrying} className={retryButtonClassName}>
        {retrying ? 'Retrying…' : 'Try again'}
      </button>
      {recoveryAction}
    </ActionRow>
  );
  return (
    <MessageScreen title="We couldn't load this page." action={retryButton}>
      <p>Check your connection.</p>
    </MessageScreen>
  );
}
