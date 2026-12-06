import type { ReactNode } from 'react';
import { BulkSelectionCount, type SelectionCountProps } from '../../../shared/ui/BulkSelectionControls';
import { bulkSelectionGroup } from '../../../shared/ui/bulkSelectionStyles';
import { DeckActionCloseButton } from './DeckActionModal';

export function BulkSelectionLayout({
  headingId,
  title,
  selectedCount,
  totalCount,
  closeLabel,
  onClose,
  children,
  actions,
}: SelectionCountProps &
  Readonly<{
    headingId: string;
    title: string;
    closeLabel: string;
    onClose: () => void;
    children: ReactNode;
    actions: ReactNode;
  }>) {
  return (
    <>
      <header className="bulk-selection-heading mb-3 flex items-start justify-between gap-2 border-b border-line pb-3">
        <div className="flex min-h-12 min-w-0 flex-wrap content-center items-center gap-2">
          <h2 id={headingId} className="text-section font-bold tracking-tight wrap-anywhere">
            {title}
          </h2>
          <BulkSelectionCount selectedCount={selectedCount} totalCount={totalCount} />
        </div>
        <DeckActionCloseButton label={closeLabel} onClose={onClose} quiet />
      </header>
      <div className={bulkSelectionGroup}>{children}</div>
      <div className="deck-actions-footer bulk-action-footer mt-3 flex flex-wrap justify-end gap-2">{actions}</div>
    </>
  );
}
