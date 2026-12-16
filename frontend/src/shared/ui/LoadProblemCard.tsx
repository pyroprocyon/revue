import { CircleAlert } from 'lucide-react';
import type { ReactNode } from 'react';
import { ReadActionButton } from './InlineRetryPanel';
import { MessageCard } from './MessageCard';
import { indigoGlassButton, secondaryButton } from './buttonStyles';

type LoadProblemCardProps = {
  title: string;
  text?: string;
  onRetry: () => void;
  retrying?: boolean;
  retryLabel?: string;
  retryButtonClassName?: string;
  secondaryAction?: ReactNode;
  mainAction?: ReactNode;
  className?: string;
};

export function LoadProblemCard({
  title,
  text = 'Check your connection and try again.',
  onRetry,
  retrying = false,
  retryLabel = 'Try again',
  mainAction,
  retryButtonClassName = mainAction ? secondaryButton : indigoGlassButton,
  secondaryAction,
  className,
}: Readonly<LoadProblemCardProps>) {
  return (
    <MessageCard
      icon={CircleAlert}
      tone="problem"
      title={title}
      className={className}
      actions={
        <>
          {secondaryAction}
          <ReadActionButton
            className={`${retryButtonClassName} max-w-full`}
            onClick={onRetry}
            disabled={retrying}
            label={retrying ? 'Retrying…' : retryLabel}
          />
          {mainAction}
        </>
      }
    >
      {text}
    </MessageCard>
  );
}
