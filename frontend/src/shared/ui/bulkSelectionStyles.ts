export const bulkSelectionGroup = 'bulk-selection-group min-w-0 border border-line';
export const bulkSelectionRows = 'divide-y divide-line';
/** One button in the place of a long list, with the list's corners and side padding. */
export const bulkSelectionOpener =
  'pressable choose-decks-row list-row flex w-full min-w-0 items-center justify-between gap-3 border border-line px-[var(--bulk-selection-row-gutter)] py-2 text-left';
export const bulkSelectionCount = 'status-label max-w-full bg-accent-soft wrap-anywhere text-accent-strong';

const rowLayout =
  'list-row flex min-w-0 cursor-pointer items-center justify-between gap-3 px-[var(--bulk-selection-row-gutter,16px)]';

export const bulkSelectionRow = `bulk-selection-row ${rowLayout}`;
export const bulkSelectAllRow = `bulk-select-all-row ${rowLayout} border-b border-line bg-accent-soft/65 py-2 text-accent-strong`;

/** Rows skip layout off screen, and reading a scroll position inside one forces it. Closing a phone sheet with 200 rows
    at 4x CPU took 1,359 ms when it read them and 292 ms without (December 15, 2026). */
export const outsideBulkSelectionRows = ':not(.bulk-selection-row, .bulk-selection-row *)';
