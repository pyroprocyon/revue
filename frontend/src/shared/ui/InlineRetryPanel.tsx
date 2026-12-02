import type { ComponentPropsWithRef, ReactNode } from 'react';
import { InlineWarning } from './InlineWarning';
import { secondaryButton } from './buttonStyles';

export function ReadProblemMessage({ children, className }: Readonly<{ children: ReactNode; className?: string }>) {
  return (
    <p role="alert" className={className}>
      <InlineWarning>{children}</InlineWarning>
    </p>
  );
}

export function ReadActionButton({
  label = 'Try again',
  className = secondaryButton,
  ...button
}: Readonly<Omit<ComponentPropsWithRef<'button'>, 'type' | 'children'> & { label?: string }>) {
  return (
    <button {...button} type="button" className={className}>
      {label}
    </button>
  );
}

export function InlineStatusNotice({
  children,
  className = '',
}: Readonly<{ children: ReactNode; className?: string }>) {
  return <output className={`block rounded-inset bg-subtle p-3 text-support ${className}`}>{children}</output>;
}

export function InlineRetryPanel({
  message,
  onRetry,
  retryLabel = 'Try again',
  disabled = false,
  children,
  className = '',
}: Readonly<{
  message: string;
  onRetry: () => void;
  retryLabel?: string;
  disabled?: boolean;
  children?: ReactNode;
  className?: string;
}>) {
  return (
    <div
      className={`w-full max-w-page rounded-control border border-line bg-surface p-compact-gutter sm:mx-auto ${className}`}
    >
      <ReadProblemMessage className="mb-3">{message}</ReadProblemMessage>
      <div className="flex flex-wrap gap-3">
        <ReadActionButton
          className={`${secondaryButton} max-w-full wrap-anywhere`}
          onClick={onRetry}
          disabled={disabled}
          label={retryLabel}
        />
        {children}
      </div>
    </div>
  );
}
