import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { Pencil, SquareCheck, Trash2 } from 'lucide-react';
import { memo, useCallback, useId, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DeckFailure, type CardDeletion, type CardDeletionTarget } from '../application/decks';
import { deckKeys } from '../../../shared/cache/queryKeys';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { randomUuid } from '../../../shared/randomUuid';
import { useStillMounted } from '../../../shared/ui/useStillMounted';
import { destructiveGlassOutlineButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { cardCountLabel, cardNoun } from '../../../shared/ui/cardCount';
import {
  bulkSelectAllRow,
  bulkSelectionGroup,
  bulkSelectionRow,
  bulkSelectionRows,
} from '../../../shared/ui/bulkSelectionStyles';
import { ConfirmationDialogContent } from '../../../shared/ui/ConfirmationDialogContent';
import { BulkSelectionFooter, BulkSelectionHeading } from './BulkSelectionParts';
import { DeckActionMenuHeading, DeckActionModal, deckActionMenuDivider, deckActionMenuRow } from './DeckActionModal';
import { DeckWriteProblem } from './DeckWriteProblem';
import { useDeckGateway } from './DeckProvider';
import { removeCachedCards, useDeckWrite, type DeckWriteState } from './useDecks';

export type CardActionItem = { id: string; question: string };
export type CardActionOpening = { id: string | null; trigger: HTMLElement; confirmDelete?: boolean };

type BaseActions = Readonly<{
  opening: CardActionOpening;
  onClose: () => void;
  onEdit: (id: string) => void;
  onRemove: (ids: readonly string[]) => void;
}>;

type DeckActions = Omit<BaseActions, 'onRemove'> &
  Readonly<{
    preview?: false;
    username: string;
    deckId: string;
    cards: readonly (CardActionItem & CardDeletionTarget)[];
    loadedOnly: boolean;
    findAdjacentCard: (id: string) => string | null;
    onRemove: (ids: readonly string[], adjacentCardId: string | null, deletion?: CardDeletion | null) => void;
  }>;

type PreviewActions = BaseActions &
  Readonly<{
    preview: true;
    cards: readonly CardActionItem[];
    matchingOnly?: boolean;
  }>;

export type CardActionsProps = DeckActions | PreviewActions;

export default function CardActions(props: CardActionsProps) {
  return props.preview ? <CardActionsDialog {...props} /> : <DeckCardActions {...props} />;
}

type CheckState = 'idle' | 'checking' | 'unavailable' | 'changed' | 'unchanged' | 'signed-out' | 'outdated';

function failedDeletionCheckState(error: unknown): CheckState {
  if (!(error instanceof DeckFailure)) return 'unavailable';
  if (error.reason === 'signed-out' || error.reason === 'outdated') return error.reason;
  return error.reason === 'not-found' ? 'changed' : 'unavailable';
}

function DeckCardActions({ username, deckId, cards, findAdjacentCard, onRemove, ...dialog }: DeckActions) {
  const gateway = useDeckGateway();
  const client = useQueryClient();
  const stillMounted = useStillMounted();
  const pending = useRef<{
    targets: readonly CardDeletionTarget[];
    adjacentCardId: string | null;
    requestId: string;
    session: string;
  } | null>(null);
  const checking = useRef(false);
  const [checkState, setCheckState] = useState<CheckState>('idle');
  const write = useDeckWrite({
    username,
    reconcileUnknown: checkResult,
    refreshBeforeReconcile: false,
  });

  async function finish(deletion: CardDeletion) {
    const attempt = pending.current;
    if (attempt?.session !== sessionSnapshot()) return;
    if (deletion.restored) {
      if (stillMounted.current) dialog.onClose();
      return;
    }
    const ids = attempt.targets.map(({ id }) => id);
    await removeCachedCards(client, deckKeys.cardPages(username, deckId), new Set(ids));
    if (attempt.session !== sessionSnapshot()) return;
    if (stillMounted.current) onRemove(ids, attempt.adjacentCardId, deletion);
  }

  async function checkResult() {
    const attempt = pending.current;
    if (checking.current || attempt?.session !== sessionSnapshot()) return false;
    checking.current = true;
    setCheckState('checking');
    try {
      const receipt = await gateway.cardDeletion(username, deckId, attempt.requestId);
      if (attempt.session !== sessionSnapshot()) return false;
      if (receipt) {
        await finish(receipt);
        return true;
      }
      const result = await gateway.cardDeletionState(username, deckId, attempt.targets);
      if (attempt.session === sessionSnapshot()) {
        setCheckState(result === 'UNCHANGED' ? 'unchanged' : 'changed');
      }
    } catch (error) {
      if (attempt.session !== sessionSnapshot()) return false;
      setCheckState(failedDeletionCheckState(error));
    } finally {
      if (attempt.session === sessionSnapshot()) await write.refresh();
      checking.current = false;
    }
    return false;
  }

  function remove(ids: readonly string[]) {
    if (write.saving || checking.current || blockDeletion(checkState, write.state)) return;
    const selected = new Set(ids);
    const targets = cards
      .filter(({ id }) => selected.has(id))
      .map(({ id, contentVersion }) => ({ id, contentVersion }));
    if (!targets.length) return;
    const requestId = randomUuid();
    pending.current = {
      targets,
      adjacentCardId: targets.length === 1 ? findAdjacentCard(targets[0].id) : null,
      requestId,
      session: sessionSnapshot(),
    };
    setCheckState('idle');
    void write.run(() => gateway.removeCards(username, deckId, targets, requestId), finish);
  }

  function prepareDelete() {
    setCheckState('idle');
    write.clearProblem();
    gateway.prepareWrite();
  }

  return (
    <CardActionsDialog
      {...dialog}
      cards={cards}
      onRemove={remove}
      onConfirmOpen={prepareDelete}
      writeState={write.state}
      checkState={checkState}
      onCheck={() => void checkResult()}
    />
  );
}

type DialogProps = BaseActions &
  Readonly<{
    cards: readonly CardActionItem[];
    preview?: boolean;
    writeState?: DeckWriteState;
    checkState?: CheckState;
    onCheck?: () => void;
    onConfirmOpen?: () => void;
    loadedOnly?: boolean;
    matchingOnly?: boolean;
  }>;

function CardActionsDialog({
  cards,
  opening,
  preview,
  writeState,
  checkState = 'idle',
  onCheck,
  onClose,
  onEdit,
  onRemove,
  onConfirmOpen,
  loadedOnly,
  matchingOnly,
}: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const listView = opening.id === null ? 'select' : 'menu';
  const [view, setView] = useState<'menu' | 'select' | 'confirm'>(opening.confirmDelete ? 'confirm' : listView);
  const [selected, setSelected] = useState(() => new Set(opening.id === null ? [] : [opening.id]));
  const [from, setFrom] = useState<'menu' | 'select'>('select');
  const menuCard = cards.find((card) => card.id === opening.id);
  const targets = cards.filter((card) => selected.has(card.id));
  const saving = writeState?.status === 'saving';
  const blocked = blockDeletion(checkState, writeState);
  const checking = checkState === 'checking';
  const action = preview ? 'Remove' : 'Delete';
  const actionLabel = `${action} ${cardCountLabel(targets.length)}`;
  const single = targets.length === 1;
  const confirmationLabel = single ? `${action} card` : actionLabel;

  const keepLabel = single ? 'Keep card' : 'Keep cards';
  const deleteDescription = single
    ? 'You can restore this card and its review progress from Recently deleted for 24 hours.'
    : 'You can restore these cards and their review progress from Recently deleted for 24 hours.';
  const removeDescription = single
    ? 'This card will be left out of this import. You can undo this.'
    : 'These cards will be left out of this import. You can undo this.';

  function confirm(source: 'menu' | 'select') {
    setFrom(source);
    onConfirmOpen?.();
    setView('confirm');
  }

  function back() {
    if (saving || checking) return;
    if (view === 'confirm' && !blocked && !opening.confirmDelete) setView(from);
    else onClose();
  }

  const toggle = useCallback((id: string, checked: boolean) => {
    setSelected((previous) => {
      const next = new Set(previous);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  }, []);

  return (
    <DeckActionModal
      headingId={titleId}
      descriptionId={view === 'confirm' ? descriptionId : undefined}
      view={view}
      selectionWidth="max-w-lg"
      onBack={back}
    >
      {view === 'menu' && (
        <>
          <h2 id={titleId} className="sr-only">
            Card actions
          </h2>
          <DeckActionMenuHeading layout="card" closeLabel="Close card actions" onClose={onClose}>
            <p className="min-w-0 self-center text-body font-bold wrap-anywhere">{questionOf(menuCard)}</p>
          </DeckActionMenuHeading>
          {menuCard && (
            <div className="mt-2 grid gap-1">
              <button type="button" onClick={() => onEdit(menuCard.id)} className={deckActionMenuRow.card}>
                <Pencil aria-hidden="true" className="size-4 shrink-0" /> Edit card
              </button>
              <button type="button" onClick={() => setView('select')} className={deckActionMenuRow.card}>
                <SquareCheck aria-hidden="true" className="size-4 shrink-0" /> Select more
              </button>
              <div className={`${deckActionMenuDivider} pt-1`}>
                <button
                  type="button"
                  onClick={() => (preview ? onRemove([menuCard.id]) : confirm('menu'))}
                  className={`${deckActionMenuRow.card} w-full text-missed`}
                >
                  <Trash2 aria-hidden="true" className="size-4 shrink-0" />
                  {preview ? 'Remove from import' : 'Delete card'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {view === 'select' && (
        <CardSelection
          titleId={titleId}
          cards={cards}
          loadedOnly={loadedOnly}
          matchingOnly={matchingOnly}
          selected={selected}
          selectedCount={targets.length}
          actionLabel={targets.length ? actionLabel : action}
          onToggle={toggle}
          onToggleAll={(checked) => setSelected(new Set(checked ? cards.map(({ id }) => id) : []))}
          onClose={onClose}
          onConfirm={() => confirm('select')}
        />
      )}
      {view === 'confirm' && (
        <ConfirmationDialogContent
          title={`${confirmationLabel}?`}
          titleId={titleId}
          description={preview ? removeDescription : deleteDescription}
          descriptionId={descriptionId}
          items={targets.map((card) => (
            <li key={card.id}>{questionOf(card)}</li>
          ))}
          density="compact"
          cancel={{ label: blocked ? 'Close' : keepLabel, disabled: saving || checking, onClick: back }}
          confirmAction={
            <button
              type="button"
              disabled={saving || blocked || targets.length !== selected.size || targets.length === 0}
              onClick={() => onRemove(targets.map(({ id }) => id))}
              className={destructiveGlassOutlineButton}
            >
              {saving ? 'Deleting…' : confirmationLabel}
            </button>
          }
        >
          <CardDeletionProblem state={writeState} checkState={checkState} onCheck={onCheck} />
        </ConfirmationDialogContent>
      )}
    </DeckActionModal>
  );
}

function CardSelection({
  titleId,
  cards,
  loadedOnly,
  matchingOnly,
  selected,
  selectedCount,
  actionLabel,
  onToggle,
  onToggleAll,
  onClose,
  onConfirm,
}: Readonly<{
  titleId: string;
  cards: readonly CardActionItem[];
  loadedOnly?: boolean;
  matchingOnly?: boolean;
  selected: ReadonlySet<string>;
  selectedCount: number;
  actionLabel: string;
  onToggle: (id: string, checked: boolean) => void;
  onToggleAll: (checked: boolean) => void;
  onClose: () => void;
  onConfirm: () => void;
}>) {
  const allSelected = selectedCount > 0 && selectedCount === cards.length;
  const scope = matchingOnly ? 'matching' : loadedOnly && 'loaded';
  const allLabel = scope ? `Select all ${cards.length} ${scope} ${cardNoun(cards.length)}` : 'Select all';
  return (
    <div className="grid min-w-0 gap-3">
      <BulkSelectionHeading
        headingId={titleId}
        title="Select cards"
        countLabel={`${selectedCount} of ${cards.length} selected`}
        closeLabel="Close selection"
        onClose={onClose}
        compact
      />
      <div className={bulkSelectionGroup}>
        <label className={bulkSelectAllRow}>
          <span className="min-w-0 wrap-anywhere">{allLabel}</span>
          <SelectionCheckbox checked={allSelected} mixed={selectedCount > 0 && !allSelected} onChange={onToggleAll} />
        </label>
        <div className={`card-selection-list max-h-[min(48dvh,24rem)] ${bulkSelectionRows}`}>
          {cards.map((card) => (
            <CardSelectionRow key={card.id} card={card} checked={selected.has(card.id)} onToggle={onToggle} />
          ))}
        </div>
      </div>
      <BulkSelectionFooter compact>
        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={onConfirm}
          className={`${destructiveGlassOutlineButton} disabled:text-muted`}
        >
          {actionLabel}
        </button>
      </BulkSelectionFooter>
    </div>
  );
}

const CardSelectionRow = memo(function CardSelectionRow({
  card,
  checked,
  onToggle,
}: Readonly<{
  card: CardActionItem;
  checked: boolean;
  onToggle: (id: string, checked: boolean) => void;
}>) {
  return (
    <label className={`${bulkSelectionRow} py-2.5 text-support`}>
      <span className="min-w-0 wrap-anywhere">{questionOf(card)}</span>
      <SelectionCheckbox checked={checked} onChange={(value) => onToggle(card.id, value)} />
    </label>
  );
});

function SelectionCheckbox({
  checked,
  mixed,
  onChange,
}: Readonly<{
  checked: boolean;
  mixed?: boolean;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <span className="grid size-5 shrink-0">
      <input
        type="checkbox"
        className="card-selection-checkbox col-start-1 row-start-1 z-1 size-full cursor-pointer accent-accent"
        checked={checked}
        ref={
          mixed === undefined
            ? undefined
            : (input) => {
                if (input) input.indeterminate = mixed;
              }
        }
        onChange={(event) => onChange(event.currentTarget.checked)}
      />
      <span aria-hidden="true" className="card-selection-mark col-start-1 row-start-1" />
    </span>
  );
}

function blockDeletion(checkState: CheckState, state?: DeckWriteState) {
  if (checkState !== 'idle' && checkState !== 'unchanged') return true;
  return state?.status === 'failed' && ['not-found', 'stale-card', 'outdated'].includes(state.reason);
}

const deletionStatus = {
  checking: 'Checking whether the cards were deleted…',
  unavailable: 'Couldn’t check which cards were deleted.',
  changed: 'The selection changed. Close this dialog and check the cards before deleting.',
  unchanged: 'The cards are still here. You can try deleting them again.',
};

function CardDeletionProblem({
  state,
  checkState,
  onCheck,
}: Readonly<{ state?: DeckWriteState; checkState: CheckState; onCheck?: () => void }>) {
  useToastFeedback('pending', checkState === 'checking' ? deletionStatus.checking : null, {
    dialog: 'deck-actions-dialog',
  });
  if (checkState === 'checking') return null;
  if (checkState === 'signed-out' || checkState === 'outdated') {
    return <DeckWriteProblem state={{ status: 'failed', reason: checkState }} />;
  }
  if (checkState !== 'idle') {
    return (
      <div className="mb-3">
        <output className="block">
          <InlineWarning>{deletionStatus[checkState]}</InlineWarning>
        </output>
        {checkState === 'unavailable' && (
          <button type="button" className={`${secondaryButton} mt-2`} onClick={onCheck}>
            Check again
          </button>
        )}
      </div>
    );
  }
  if (state?.status === 'failed' && state.reason === 'stale-card') {
    return (
      <p role="alert" className="mb-3">
        <InlineWarning>A selected card changed. Close this dialog and check the cards before deleting.</InlineWarning>
      </p>
    );
  }
  return state && <DeckWriteProblem state={state} />;
}

function questionOf(card: CardActionItem | undefined) {
  return card?.question.trim() || 'Card without a question';
}
