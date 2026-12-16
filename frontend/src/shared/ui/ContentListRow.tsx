import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';

type ContentListRowProps = Omit<ComponentPropsWithoutRef<'button'>, 'type'> & {
  indicator?: 'open' | 'expand';
  highlighted?: boolean;
};

export function ContentListRow({
  indicator,
  highlighted,
  children,
  className,
  ...button
}: Readonly<ContentListRowProps>) {
  const selected = button['aria-pressed'] === true || highlighted === true;
  const direction = selected ? 'selected' : indicator;
  const Chevron = direction === 'expand' ? ChevronDown : ChevronRight;

  return (
    <button
      {...button}
      type="button"
      className={`content-list-row pressable relative grid min-w-0 items-center gap-[min(0.75rem,12px)] text-start ${selected ? 'content-row-selected' : ''} ${className ?? ''}`}
    >
      {children}
      {direction && <Chevron aria-hidden="true" data-row-indicator={direction} />}
    </button>
  );
}
