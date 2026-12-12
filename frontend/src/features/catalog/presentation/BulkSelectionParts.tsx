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
  description,
  children,
  belowList,
  toolsAboveList = false,
  actions,
}: SelectionCountProps &
  Readonly<{
    headingId: string;
    title: string;
    closeLabel: string;
    onClose: () => void;
    description?: ReactNode;
    children: ReactNode;
    belowList?: ReactNode;
    toolsAboveList?: boolean;
    actions: ReactNode;
  }>) {
  return (
    <>
      <header className="bulk-selection-heading mb-2 flex items-start justify-between gap-2 pb-2.5">
        <div className="flex min-h-target min-w-0 flex-wrap content-center items-center gap-2">
          <h2 id={headingId} className="text-section font-bold tracking-tight wrap-anywhere">
            {title}
          </h2>
          <BulkSelectionCount selectedCount={selectedCount} totalCount={totalCount} />
        </div>
        <DeckActionCloseButton label={closeLabel} onClose={onClose} quiet />
      </header>
      {description}
      <div className={toolsAboveList ? `${bulkSelectionGroup} bulk-selection-group-below-tools` : bulkSelectionGroup}>
        {children}
      </div>
      {belowList}
      <div className="deck-actions-footer bulk-action-footer mt-3 flex flex-wrap justify-end gap-2">{actions}</div>
    </>
  );
}
