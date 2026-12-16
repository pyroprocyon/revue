import { CircleAlert } from 'lucide-react';
import type { ComponentProps } from 'react';

export function InlineWarning({ children, className = '', ...props }: Readonly<ComponentProps<'span'>>) {
  return (
    <span
      {...props}
      className={`flex items-start gap-[min(0.5rem,8px)] text-label font-semibold text-destructive ${className}`}
    >
      <CircleAlert aria-hidden="true" className="mt-0.5 size-[min(1rem,16px)] shrink-0" />
      <span className="min-w-0 wrap-anywhere">{children}</span>
    </span>
  );
}

export function ProblemMessage({ children, ...props }: Readonly<ComponentProps<'p'>>) {
  return (
    <p role="alert" {...props}>
      <InlineWarning>{children}</InlineWarning>
    </p>
  );
}

export function FieldWarning({ children, className = 'mt-3', ...props }: Readonly<ComponentProps<'p'>>) {
  return (
    <p {...props} className={className}>
      <InlineWarning>{children}</InlineWarning>
    </p>
  );
}
