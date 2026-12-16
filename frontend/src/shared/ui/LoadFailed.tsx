import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { indigoGlassButton } from './buttonStyles';
import { MessageScreen } from './MessageScreen';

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
  return (
    <MessageScreen
      title="We couldn’t load this page"
      icon={CircleAlert}
      tone="problem"
      action={
        <>
          {recoveryAction}
          <button
            type="button"
            onClick={onRetry}
            disabled={retrying}
            aria-busy={retrying}
            className={retryButtonClassName}
          >
            {retrying ? 'Retrying…' : 'Try again'}
          </button>
        </>
      }
    >
      Check your connection and try again.
    </MessageScreen>
  );
}
