import type { ReactNode } from 'react';
import { bulkSelectionCount } from '../../../shared/ui/bulkSelectionStyles';
import { DeckActionCloseButton } from './DeckActionModal';

export function BulkSelectionHeading({
  headingId,
  title,
  countLabel,
  closeLabel,
  onClose,
  compact = false,
}: Readonly<{
  headingId: string;
  title: string;
  countLabel: string;
  closeLabel: string;
  onClose: () => void;
  compact?: boolean;
}>) {
  const Heading = compact ? 'div' : 'header';
  return (
    <Heading
      className={
        compact
          ? 'flex items-center justify-between gap-2'
          : 'mb-3 flex items-start justify-between gap-2 border-b border-line pb-3'
      }
    >
      <div
        className={
          compact ? 'grid min-w-0 gap-0.5' : 'flex min-h-12 min-w-0 flex-wrap content-center items-center gap-2'
        }
      >
        <h2
          id={headingId}
          className={compact ? 'text-body font-bold' : 'text-section font-bold tracking-tight wrap-anywhere'}
        >
          {title}
        </h2>
        <output className={compact ? 'text-label font-semibold text-muted' : bulkSelectionCount}>{countLabel}</output>
      </div>
      <DeckActionCloseButton label={closeLabel} onClose={onClose} quiet={compact} />
    </Heading>
  );
}

export function BulkSelectionFooter({
  compact = false,
  children,
}: Readonly<{ compact?: boolean; children: ReactNode }>) {
  return (
    <div
      className={
        compact ? 'flex justify-end' : 'deck-actions-footer bulk-action-footer mt-3 flex flex-wrap gap-2 sm:justify-end'
      }
    >
      {children}
    </div>
  );
}
