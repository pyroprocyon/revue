import { bulkSelectAllRow, bulkSelectionCount } from './bulkSelectionStyles';
import { SelectionCheckbox } from './SelectionCheckbox';

export type SelectionScope = 'view' | 'page' | 'loaded';

const scopeSuffix = { view: ' in this view', page: ' on this page', loaded: ' currently loaded' };

/** Without a total, the count reads "2 selected", for a choice that spans more than the cards shown. */
export type SelectionCountProps = Readonly<{ selectedCount: number; totalCount?: number }>;

export function BulkSelectionCount({ selectedCount, totalCount }: SelectionCountProps) {
  const count = totalCount === undefined ? selectedCount : `${selectedCount} of ${totalCount}`;
  return <output className={bulkSelectionCount}>{`${count} selected`}</output>;
}

export function BulkSelectAll({
  items,
  selected,
  noun,
  scope,
  matching,
  disabled,
  onSelectionChange,
}: Readonly<{
  items: readonly { id: string }[];
  selected: ReadonlySet<string>;
  noun: 'card' | 'deck' | 'reviewer';
  scope?: SelectionScope;
  matching?: boolean;
  disabled?: boolean;
  onSelectionChange: (selected: Set<string>) => void;
}>) {
  if (items.length === 0) return null;
  const checkedCount = items.filter(({ id }) => selected.has(id)).length;
  const allChecked = checkedCount === items.length;
  const quantity = `${items.length} ${matching ? 'matching ' : ''}${noun}${items.length === 1 ? '' : 's'}`;

  function toggleAll(checked: boolean) {
    const next = new Set(selected);
    for (const { id } of items) {
      if (checked) next.add(id);
      else next.delete(id);
    }
    onSelectionChange(next);
  }

  return (
    <label className={bulkSelectAllRow}>
      <span className="min-w-0 wrap-anywhere">
        Select all {quantity}
        {scope && scopeSuffix[scope]}
      </span>
      <SelectionCheckbox
        checked={allChecked}
        mixed={checkedCount > 0 && !allChecked}
        disabled={disabled}
        onChange={toggleAll}
      />
    </label>
  );
}
