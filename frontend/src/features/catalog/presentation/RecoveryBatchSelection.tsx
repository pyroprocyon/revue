import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { ButtonRow } from '../../../shared/ui/LayoutParts';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { RECENTLY_DELETED_PATH } from '../../../shared/navigation/paths';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { bulkSelectionRow, bulkSelectionRows } from '../../../shared/ui/bulkSelectionStyles';
import { indigoGlassButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { ReadActionButton } from '../../../shared/ui/InlineRetryPanel';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { PageControls } from '../../../shared/ui/PageControls';
import { SelectionCheckbox } from '../../../shared/ui/SelectionCheckbox';
import { DeckFailure, type RecentCardDeletion, type RecentDeckDeletion, type RecoveryPage } from '../application/decks';
import { BulkSelectAll } from '../../../shared/ui/BulkSelectionControls';
import { BulkSelectionLayout } from './BulkSelectionParts';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { useDeckGateway } from './DeckProvider';

type RecoveryBatchSelectionProps = {
  entry: RecentCardDeletion | RecentDeckDeletion;
  batchLabel: string;
  timeLeft: string;
  username: string;
  saving: boolean;
  disabled: boolean;
  onRestore: (ids: readonly string[]) => void;
  onClose: () => void;
};

export function RecoveryBatchSelection({
  entry,
  batchLabel,
  timeLeft,
  username,
  saving,
  disabled,
  onRestore,
  onClose,
}: Readonly<RecoveryBatchSelectionProps>) {
  const gateway = useDeckGateway();
  const headingId = useId();
  const descriptionId = useId();
  const listId = useId();
  const deckId = 'deckId' in entry ? entry.deckId : undefined;
  const isCardBatch = deckId !== undefined;
  const count = 'deckId' in entry ? entry.cardCount : entry.deckCount;
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  const [page, setPage] = useState(0);
  const [batchCount, setBatchCount] = useState(count);
  if (batchCount !== count && !saving) {
    setBatchCount(count);
    setChecked(new Set());
    setPage(0);
  }
  const members = useQuery({
    queryKey: [...deckKeys.recentlyDeleted(username), 'items', deckId, entry.requestId, batchCount, page],
    queryFn: ({ signal }) => gateway.recoveryItems(username, { requestId: entry.requestId, deckId, page }, signal),
  });
  const paged = page > 0 || Boolean(members.data?.hasNext);
  const selectedCount = checked.size;
  const noun = isCardBatch ? 'card' : 'deck';
  const selectedNoun = selectedCount === 1 ? noun : `${noun}s`;
  const restoreLabel = selectedCount ? `Restore ${selectedCount} ${selectedNoun}` : 'Restore selected';

  function turnPage(next: number) {
    setPage(next);
    const list = document.getElementById(listId);
    list?.closest('.bulk-selection-group')?.scrollTo({ top: 0 });
    list?.focus();
  }

  if (members.error instanceof DeckFailure && members.error.reason === 'signed-out') {
    return <SessionExpiredRedirect returnTo={RECENTLY_DELETED_PATH} />;
  }

  return (
    <DeckActionModal
      headingId={headingId}
      descriptionId={descriptionId}
      view="select"
      onBack={onClose}
      onCloseGesture={onClose}
      saving={saving}
    >
      <BulkSelectionLayout
        headingId={headingId}
        title={isCardBatch ? 'Restore cards' : 'Restore decks'}
        selectedCount={selectedCount}
        totalCount={batchCount}
        closeLabel="Close restore selection"
        onClose={onClose}
        description={
          <p id={descriptionId} className="mb-3 text-label text-muted wrap-anywhere">
            {batchLabel} · {timeLeft}
          </p>
        }
        belowList={
          paged && (
            <PageControls
              label="Batch items"
              className="mt-2"
              onPrevious={!disabled && page > 0 ? () => turnPage(page - 1) : undefined}
              onNext={!disabled && members.data?.hasNext ? () => turnPage(page + 1) : undefined}
            />
          )
        }
        actions={
          <FocusKeepingButton
            className={`${indigoGlassButton} max-w-full wrap-anywhere`}
            unavailable={disabled || !selectedCount}
            aria-busy={saving}
            onClick={() => onRestore([...checked])}
          >
            {saving ? 'Restoring…' : restoreLabel}
          </FocusKeepingButton>
        }
      >
        <div id={listId} tabIndex={-1} className="min-w-0 outline-none">
          <RecoveryBatchItems
            members={members}
            noun={noun}
            paged={paged}
            checked={checked}
            disabled={disabled}
            onSelectionChange={setChecked}
          />
        </div>
      </BulkSelectionLayout>
    </DeckActionModal>
  );
}

function RecoveryBatchItems({
  members,
  noun,
  paged,
  checked,
  disabled,
  onSelectionChange,
}: Readonly<{
  members: UseQueryResult<RecoveryPage>;
  noun: 'card' | 'deck';
  paged: boolean;
  checked: ReadonlySet<string>;
  disabled: boolean;
  onSelectionChange: (checked: Set<string>) => void;
}>) {
  if (members.isPending) return <LoadingPlaceholder kind="rows">Loading deleted {noun}s…</LoadingPlaceholder>;
  if (members.isError) {
    return (
      <div className="p-compact-gutter">
        <ProblemMessage className="mb-3">Couldn’t load the items in this batch.</ProblemMessage>
        <ButtonRow>
          <ReadActionButton
            className={`${secondaryButton} max-w-full wrap-anywhere`}
            onClick={() => void members.refetch()}
            disabled={members.isFetching}
          />
        </ButtonRow>
      </div>
    );
  }
  const { items } = members.data;
  if (items.length === 0) {
    return <p className="p-3 text-label text-muted">There are no items left to restore in this batch.</p>;
  }
  return (
    <>
      <BulkSelectAll
        items={items}
        selected={checked}
        noun={noun}
        scope={paged ? 'page' : undefined}
        disabled={disabled}
        onSelectionChange={onSelectionChange}
      />
      <fieldset disabled={disabled} className={`min-w-0 ${bulkSelectionRows}`}>
        <legend className="sr-only">{noun === 'card' ? 'Cards to restore' : 'Decks to restore'}</legend>
        {items.map((item) => (
          <label
            key={item.id}
            className={`${bulkSelectionRow} ${item.cardCount == null ? '' : 'list-row-two-line'} py-2`}
          >
            <span className="min-w-0 flex-1">
              <span className="block wrap-anywhere">{item.name}</span>
              {item.cardCount != null && (
                <span className="block text-label font-normal text-muted">{cardCountLabel(item.cardCount)}</span>
              )}
            </span>
            <SelectionCheckbox
              label={item.name}
              checked={checked.has(item.id)}
              onChange={(selected) => {
                const next = new Set(checked);
                if (selected) next.add(item.id);
                else next.delete(item.id);
                onSelectionChange(next);
              }}
            />
          </label>
        ))}
      </fieldset>
    </>
  );
}
