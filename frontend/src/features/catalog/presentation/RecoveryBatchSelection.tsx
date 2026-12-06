import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { bulkSelectionRow, bulkSelectionRows } from '../../../shared/ui/bulkSelectionStyles';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { InlineRetryPanel } from '../../../shared/ui/InlineRetryPanel';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { PageControls } from '../../../shared/ui/PageControls';
import { SelectionCheckbox } from '../../../shared/ui/SelectionCheckbox';
import { DeckFailure, type RecentCardDeletion, type RecentDeckDeletion } from '../application/decks';
import { BulkSelectAll, BulkSelectionCount } from '../../../shared/ui/BulkSelectionControls';
import { useDeckGateway } from './DeckProvider';

type RecoveryBatchSelectionProps = {
  id: string;
  entry: RecentCardDeletion | RecentDeckDeletion;
  username: string;
  saving: boolean;
  disabled: boolean;
  onRestore: (button: HTMLButtonElement, ids: readonly string[]) => void;
};

export function RecoveryBatchSelection({
  id,
  entry,
  username,
  saving,
  disabled,
  onRestore,
}: Readonly<RecoveryBatchSelectionProps>) {
  const gateway = useDeckGateway();
  const deckId = 'deckId' in entry ? entry.deckId : undefined;
  const isCardBatch = deckId !== undefined;
  const count = 'deckId' in entry ? entry.cardCount : entry.deckCount;
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [page, setPage] = useState(0);
  const members = useQuery({
    queryKey: [...deckKeys.recentlyDeleted(username), 'items', deckId, entry.requestId, count, page],
    queryFn: ({ signal }) => gateway.recoveryItems(username, { requestId: entry.requestId, deckId, page }, signal),
  });
  const items = members.data?.items ?? [];
  const selectedCount = checked.size;
  const noun = isCardBatch ? 'card' : 'deck';
  const selectedNoun = selectedCount === 1 ? noun : `${noun}s`;
  const restoreLabel = selectedCount ? `Restore ${selectedCount} ${selectedNoun}` : 'Restore selected';

  function turnPage(next: number) {
    setPage(next);
    document.getElementById(id)?.focus();
  }

  if (members.error instanceof DeckFailure && members.error.reason === 'signed-out') {
    return <SessionExpiredRedirect returnTo={RECENTLY_DELETED_PATH} />;
  }

  return (
    <div id={id} tabIndex={-1} className="mt-3 min-w-0">
      {members.isPending && <LoadingPlaceholder kind="rows">Loading deleted {noun}s…</LoadingPlaceholder>}
      {members.isError && (
        <InlineRetryPanel
          message="Couldn’t load the items in this batch."
          onRetry={() => void members.refetch()}
          disabled={members.isFetching}
        />
      )}
      {members.isSuccess && items.length === 0 && (
        <p className="p-2 text-support text-muted">There are no items left to restore in this batch.</p>
      )}
      {members.isSuccess && items.length > 0 && (
        <div className="border-y border-line">
          <BulkSelectAll
            items={items}
            selected={checked}
            noun={noun}
            scope={page > 0 || members.data.hasNext ? 'page' : undefined}
            disabled={disabled}
            onSelectionChange={setChecked}
          />
          <fieldset
            disabled={disabled}
            className={`collection-selection-list min-w-0 ${bulkSelectionRows} @max-[13rem]/workspace:max-h-none! [--bulk-selection-inner-radius:0px]`}
          >
            <legend className="sr-only">{isCardBatch ? 'Cards to restore' : 'Decks to restore'}</legend>
            {items.map((item) => (
              <label key={item.id} className={`${bulkSelectionRow} gap-[min(0.75rem,12px)]! py-2 pe-2! ps-[14px]!`}>
                <span className="min-w-0 flex-1">
                  <span className="block text-body font-semibold wrap-anywhere">{item.name}</span>
                  {item.cardCount != null && (
                    <span className="block text-support text-muted">{cardCountLabel(item.cardCount)}</span>
                  )}
                </span>
                <SelectionCheckbox
                  label={item.name}
                  checked={checked.has(item.id)}
                  onChange={(selected) => {
                    const next = new Set(checked);
                    if (selected) next.add(item.id);
                    else next.delete(item.id);
                    setChecked(next);
                  }}
                />
              </label>
            ))}
          </fieldset>
        </div>
      )}
      {(page > 0 || members.data?.hasNext) && (
        <PageControls
          label="Batch items"
          compact
          className="mt-2"
          onPrevious={!disabled && page > 0 ? () => turnPage(page - 1) : undefined}
          onNext={!disabled && members.data?.hasNext ? () => turnPage(page + 1) : undefined}
        />
      )}
      {members.isSuccess && items.length > 0 && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 px-2">
          <BulkSelectionCount selectedCount={selectedCount} totalCount={count} />
          <button
            type="button"
            className={`${indigoGlassButton} ms-auto max-w-full px-[min(1.25rem,20px)]! wrap-anywhere`}
            disabled={disabled || !selectedCount}
            onClick={(event) => onRestore(event.currentTarget, [...checked])}
          >
            {saving ? 'Restoring…' : restoreLabel}
          </button>
        </div>
      )}
    </div>
  );
}
