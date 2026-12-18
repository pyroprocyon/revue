import type { ComponentProps, Ref } from 'react';
import { DeckActionCloseButton } from '../../../shared/ui/DeckActionModal';
import { cardPaneGutters } from './cardBrowserLayout';

type CardBrowserPaneProps = Pick<ComponentProps<'section'>, 'id' | 'tabIndex' | 'children' | 'className'> & {
  label: string;
  reviewerCard?: boolean;
};

export function CardBrowserPane({
  label,
  className,
  reviewerCard = false,
  ...section
}: Readonly<CardBrowserPaneProps>) {
  const reviewerFocus = reviewerCard
    ? 'focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-saved-set'
    : '';
  return (
    <section
      {...section}
      aria-label={label}
      className={`${className ?? ''} ${cardPaneGutters} rounded-card pearl-card-finish py-5 ${reviewerFocus}`}
    />
  );
}

export function SettingsPaneHeading({
  id,
  headingRef,
  title,
  closeLabel,
  onClose,
  inSheet = false,
}: Readonly<{
  id?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  title: string;
  closeLabel: string;
  onClose?: () => void;
  inSheet?: boolean;
}>) {
  return (
    <div className={`flex items-center justify-between gap-2 ${inSheet ? 'pb-2 pl-2' : ''}`}>
      <h2
        id={id}
        ref={headingRef}
        tabIndex={-1}
        className={`min-w-0 flex-1 font-bold outline-none ${inSheet ? 'text-body' : 'text-section'}`}
      >
        {title}
      </h2>
      {onClose && <DeckActionCloseButton label={closeLabel} onClose={onClose} />}
    </div>
  );
}
