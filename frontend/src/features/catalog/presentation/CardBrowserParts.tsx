import { X } from 'lucide-react';
import type { ComponentProps, Ref } from 'react';
import { IconButton, roundIconButton } from '../../../shared/ui/IconButton';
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
  const surface = reviewerCard
    ? 'border border-saved-set/25 shadow-control focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-saved-set'
    : 'shadow-card';
  return (
    <section
      {...section}
      aria-label={label}
      className={`${className ?? ''} ${cardPaneGutters} rounded-card bg-surface py-5 ${surface}`}
    />
  );
}

export function SettingsPaneHeading({
  id,
  headingRef,
  title,
  closeLabel,
  onClose,
}: Readonly<{
  id?: string;
  headingRef: Ref<HTMLHeadingElement>;
  title: string;
  closeLabel: string;
  onClose?: () => void;
}>) {
  return (
    <div className="flex items-start gap-3">
      <h2 id={id} ref={headingRef} tabIndex={-1} className="min-w-0 flex-1 text-section font-bold outline-none">
        {title}
      </h2>
      {onClose && (
        <IconButton
          label={closeLabel}
          onClick={onClose}
          className={`${roundIconButton} -mt-1 -mr-2 size-12 shrink-0 text-muted`}
        >
          <X aria-hidden="true" className="size-5" />
        </IconButton>
      )}
    </div>
  );
}
