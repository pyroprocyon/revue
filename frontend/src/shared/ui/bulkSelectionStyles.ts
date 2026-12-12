export const bulkSelectionGroup = 'bulk-selection-group min-w-0 border border-line';
export const bulkSelectionRows = 'divide-y divide-line';
export const bulkSelectionCount =
  'status-pill max-w-full bg-accent-soft text-support font-semibold wrap-anywhere text-accent-strong [--status-pill-inline-padding:10px]';

const rowLayout =
  'flex min-h-target min-w-0 cursor-pointer items-center justify-between gap-3 px-[var(--bulk-selection-row-gutter,16px)]';

export const bulkSelectionRow = `bulk-selection-row ${rowLayout}`;
export const bulkSelectAllRow = `bulk-select-all-row ${rowLayout} border-b border-line bg-accent-soft/65 py-2.5 text-support font-semibold text-accent-strong`;
