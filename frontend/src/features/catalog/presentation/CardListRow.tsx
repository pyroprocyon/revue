import { ChevronDown, ChevronRight } from 'lucide-react';
import type { ComponentPropsWithoutRef } from 'react';

export const cardListQuestion = 'line-clamp-2 text-label font-semibold whitespace-pre-line wrap-anywhere';

type CardListRowProps = Omit<ComponentPropsWithoutRef<'button'>, 'type'> & {
  indicator?: 'open' | 'expand';
};

export function CardListRow({ indicator, children, className, ...button }: Readonly<CardListRowProps>) {
  const direction = button['aria-pressed'] === true ? 'selected' : indicator;
  const Chevron = direction === 'expand' ? ChevronDown : ChevronRight;

  return (
    <button
      {...button}
      type="button"
      className={`deck-card-row pressable relative grid min-w-0 items-center gap-3 text-start ${className ?? ''}`}
    >
      {children}
      {direction && <Chevron aria-hidden="true" data-card-row-indicator={direction} />}
    </button>
  );
}
