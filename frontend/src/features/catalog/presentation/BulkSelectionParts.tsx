import type { ReactNode } from 'react';
import { BulkSelectionCount, type SelectionCountProps } from '../../../shared/ui/BulkSelectionControls';
import { bulkSelectionGroup } from '../../../shared/ui/bulkSelectionStyles';
import { DeckActionCloseButton } from '../../../shared/ui/DeckActionModal';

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
  steadyHeight = false,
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
    /** Keeps the sheet's height while a search changes the number of rows. */
    steadyHeight?: boolean;
    actions: ReactNode;
  }>) {
  const list = (
    <>
      <div className={bulkSelectionGroup}>{children}</div>
      {belowList && <div>{belowList}</div>}
    </>
  );
  return (
    <>
      <header className="bulk-selection-heading mb-2 flex items-start justify-between gap-2 pb-3">
        <div className="flex min-h-target min-w-0 flex-wrap content-center items-center gap-2">
          <h2 id={headingId} className="text-section font-bold tracking-tight wrap-anywhere">
            {title}
          </h2>
          <BulkSelectionCount selectedCount={selectedCount} totalCount={totalCount} />
        </div>
        <DeckActionCloseButton label={closeLabel} onClose={onClose} />
      </header>
      {description}
      {steadyHeight ? <div className="bulk-selection-steady">{list}</div> : list}
      <div className="deck-actions-footer mt-3 flex flex-wrap justify-end gap-2">{actions}</div>
    </>
  );
}
