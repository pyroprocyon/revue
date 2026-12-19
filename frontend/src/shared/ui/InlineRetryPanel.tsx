import type { ComponentPropsWithRef, ReactNode, Ref } from 'react';
import { ButtonRow } from './LayoutParts';
import { ProblemMessage } from './InlineWarning';
import { secondaryButton } from './buttonStyles';

export function ReadActionButton({
  label = 'Try again',
  className = secondaryButton,
  disabled,
  ...button
}: Readonly<Omit<ComponentPropsWithRef<'button'>, 'type' | 'children'> & { label?: string }>) {
  return (
    <button aria-busy={disabled} {...button} type="button" data-read-action disabled={disabled} className={className}>
      {label}
    </button>
  );
}

export function InlineStatusNotice({
  children,
  className = '',
}: Readonly<{ children: ReactNode; className?: string }>) {
  return <output className={`block rounded-inset bg-subtle p-3 text-label ${className}`}>{children}</output>;
}

export function InlineRetryPanel({
  message,
  onRetry,
  retryLabel = 'Try again',
  retryRef,
  disabled = false,
  secondaryAction,
  children,
  className = '',
}: Readonly<{
  message: string;
  onRetry: () => void;
  retryLabel?: string;
  retryRef?: Ref<HTMLButtonElement>;
  disabled?: boolean;
  secondaryAction?: ReactNode;
  children?: ReactNode;
  className?: string;
}>) {
  return (
    <div
      className={`w-full max-w-page rounded-control border border-line bg-surface p-compact-gutter sm:mx-auto ${className}`}
    >
      <ProblemMessage className="mb-3">{message}</ProblemMessage>
      <ButtonRow>
        {secondaryAction}
        <ReadActionButton
          ref={retryRef}
          className={`${secondaryButton} max-w-full wrap-anywhere`}
          onClick={onRetry}
          disabled={disabled}
          label={retryLabel}
        />
        {children}
      </ButtonRow>
    </div>
  );
}
