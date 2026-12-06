import type { ReactNode } from 'react';
import { bulkSelectionRow, bulkSelectionRows } from '../../../shared/ui/bulkSelectionStyles';
import { SelectionCheckbox } from '../../../shared/ui/SelectionCheckbox';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { BulkSelectAll, type SelectionScope } from '../../../shared/ui/BulkSelectionControls';
import { BulkSelectionLayout } from './BulkSelectionParts';
import { DeckActionMenuHeading, deckActionMenuDivider, deckActionMenuRow } from './DeckActionModal';

type CollectionItem = Readonly<{ id: string; title: string; cardCount: number }>;

export function CollectionActionMenu({
  item,
  headingId,
  closeLabel,
  onClose,
  available,
  unavailableMessage,
  children,
}: Readonly<{
  item: CollectionItem;
  headingId: string;
  closeLabel: string;
  onClose: () => void;
  available: boolean;
  unavailableMessage: string;
  children: ReactNode;
}>) {
  return (
    <>
      <DeckActionMenuHeading layout="collection" closeLabel={closeLabel} onClose={onClose}>
        <div className="min-w-0">
          <h2 id={headingId} className="text-body font-bold tracking-tight wrap-anywhere">
            {item.title}
          </h2>
          <p className="text-support text-muted">{cardCountLabel(item.cardCount)}</p>
        </div>
      </DeckActionMenuHeading>
      {!available && <output className="mt-3 block text-support text-muted">{unavailableMessage}</output>}
      <fieldset disabled={!available} className="mt-2 grid min-w-0 gap-0.5">
        {children}
      </fieldset>
    </>
  );
}

export function CollectionMenuItem({
  onClick,
  destructive = false,
  children,
}: Readonly<{ onClick: () => void; destructive?: boolean; children: ReactNode }>) {
  const button = (
    <button
      type="button"
      className={
        destructive
          ? `${deckActionMenuRow.collection} text-destructive hover:bg-highlight-soft`
          : deckActionMenuRow.collection
      }
      onClick={onClick}
    >
      {children}
    </button>
  );

  return destructive ? <div className={`${deckActionMenuDivider} pt-0.5`}>{button}</div> : button;
}

export function CollectionSelection({
  headingId,
  title,
  closeLabel,
  onClose,
  legend,
  emptyMessage,
  choices,
  selected,
  selectedCount,
  noun,
  scope,
  matching,
  onSelectionChange,
  includeCardCountInLabel = false,
  children,
}: Readonly<{
  headingId: string;
  title: string;
  closeLabel: string;
  onClose: () => void;
  legend: string;
  emptyMessage: string;
  choices: readonly CollectionItem[];
  selected: ReadonlySet<string>;
  selectedCount: number;
  noun: 'deck' | 'reviewer';
  scope: SelectionScope;
  matching: boolean;
  onSelectionChange: (selected: Set<string>) => void;
  includeCardCountInLabel?: boolean;
  children: ReactNode;
}>) {
  return (
    <BulkSelectionLayout
      headingId={headingId}
      title={title}
      selectedCount={selectedCount}
      totalCount={choices.length}
      closeLabel={closeLabel}
      onClose={onClose}
      actions={children}
    >
      <BulkSelectAll
        items={choices}
        selected={selected}
        noun={noun}
        scope={scope}
        matching={matching}
        onSelectionChange={onSelectionChange}
      />
      <fieldset className={`collection-selection-list min-w-0 ${bulkSelectionRows}`}>
        <legend className="sr-only">{legend}</legend>
        {choices.map((item) => {
          const inputId = `${headingId}-${item.id}`;
          return (
            <label key={item.id} htmlFor={inputId} className={`${bulkSelectionRow} py-2`}>
              {includeCardCountInLabel && <span className="sr-only">Select</span>}
              <span className="min-w-0 flex-1">
                <span className="block text-body font-semibold wrap-anywhere">{item.title}</span>
                <span className="block text-label text-muted">{cardCountLabel(item.cardCount)}</span>
              </span>
              <SelectionCheckbox
                id={inputId}
                label={includeCardCountInLabel ? undefined : `Select ${item.title}`}
                checked={selected.has(item.id)}
                onChange={(checked) => {
                  const next = new Set(selected);
                  if (checked) next.add(item.id);
                  else next.delete(item.id);
                  onSelectionChange(next);
                }}
              />
            </label>
          );
        })}
        {choices.length === 0 && <p className="px-2 py-3 text-muted">{emptyMessage}</p>}
      </fieldset>
    </BulkSelectionLayout>
  );
}
