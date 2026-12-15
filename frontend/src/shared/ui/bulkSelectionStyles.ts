export const bulkSelectionGroup = 'bulk-selection-group min-w-0 border border-line';
export const bulkSelectionRows = 'divide-y divide-line';
export const bulkSelectionCount =
  'status-pill max-w-full bg-accent-soft text-support font-semibold wrap-anywhere text-accent-strong [--status-pill-inline-padding:10px]';

const rowLayout =
  'flex min-h-target min-w-0 cursor-pointer items-center justify-between gap-3 px-[var(--bulk-selection-row-gutter,16px)]';

export const bulkSelectionRow = `bulk-selection-row ${rowLayout}`;
export const bulkSelectAllRow = `bulk-select-all-row ${rowLayout} border-b border-line bg-accent-soft/65 py-2.5 text-support font-semibold text-accent-strong`;

/** Rows skip layout off screen, and reading a scroll position inside one forces it. Closing a phone sheet with 200 rows
    at 4x CPU took 1,359 ms when it read them and 292 ms without (December 15, 2026). */
export const outsideBulkSelectionRows = ':not(.bulk-selection-row, .bulk-selection-row *)';
