import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';

export const cardListQuestion = 'line-clamp-2 text-label font-semibold whitespace-pre-line wrap-anywhere';

type CardListRowProps = Omit<ComponentPropsWithoutRef<'button'>, 'type'> & {
  indicator?: 'open' | 'expand';
  highlighted?: boolean;
};

export function CardListRow({ indicator, highlighted, children, className, ...button }: Readonly<CardListRowProps>) {
  const selected = button['aria-pressed'] === true || highlighted === true;
  const direction = selected ? 'selected' : indicator;
  const Chevron = direction === 'expand' ? ChevronDown : ChevronRight;

  return (
    <button
      {...button}
      type="button"
      className={`deck-card-row pressable relative grid min-w-0 items-center gap-3 text-start ${selected ? 'card-row-highlight' : ''} ${className ?? ''}`}
    >
      {children}
      {direction && <Chevron aria-hidden="true" data-card-row-indicator={direction} />}
    </button>
  );
}
