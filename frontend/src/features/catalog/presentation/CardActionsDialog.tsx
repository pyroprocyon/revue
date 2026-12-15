import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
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
import {
  destructiveChoiceButton,
  destructiveGlassOutlineButton,
  secondaryButton,
} from '../../../shared/ui/buttonStyles';
import { DeckUndoWindow } from './DeckUndoWindow';
import { cardCountLabel } from '../../../shared/ui/cardCount';
import { bulkSelectionRow, bulkSelectionRows } from '../../../shared/ui/bulkSelectionStyles';
import { ConfirmationDialogContent } from '../../../shared/ui/ConfirmationDialogContent';
import { SelectionCheckbox } from '../../../shared/ui/SelectionCheckbox';
import { BulkSelectAll, type SelectionScope } from '../../../shared/ui/BulkSelectionControls';
import { BulkSelectionLayout } from './BulkSelectionParts';
import { ActionGroup, ActionRow } from './ActionRows';
import { DeckActionCloseButton, DeckActionModal, focusDialogStart } from './DeckActionModal';
import { DeckWriteProblem } from './DeckWriteProblem';
import { useDeckGateway } from './DeckProvider';
import { removeCachedCards, useDeckWrite, type DeckWriteState } from './useDecks';

export type CardActionItem = { id: string; question: string };
export type CardActionOpening = { id: string | null; trigger: HTMLElement };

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
    scope?: SelectionScope;
    matchingOnly: boolean;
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
    const restored = new Set(deletion.restoredCardIds);
    const ids = attempt.targets.map(({ id }) => id).filter((id) => !restored.has(id));
    await removeCachedCards(client, deckKeys.cardPages(username, deckId), new Set(ids));
    if (attempt.session !== sessionSnapshot()) return;
    if (stillMounted.current) onRemove(ids, attempt.adjacentCardId, { ...deletion, cardCount: ids.length });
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
    scope?: SelectionScope;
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
  scope,
  matchingOnly,
}: DialogProps) {
  const titleId = useId();
  const descriptionId = useId();
  const undoWindowId = useId();
  const startView = opening.id === null ? 'select' : 'menu';
  const [view, setView] = useState<'menu' | 'select' | 'confirm'>(startView);
  const [from, setFrom] = useState<'menu' | 'select'>(startView);
  const [selected, setSelected] = useState(() => new Set(opening.id === null ? [] : [opening.id]));
  const restoreNoteId = preview ? '' : ` ${undoWindowId}`;
  const menuCard = cards.find((card) => card.id === opening.id);
  const targets = cards.filter((card) => selected.has(card.id));
  const saving = writeState?.status === 'saving';
  const blocked = blockDeletion(checkState, writeState);
  const checking = checkState === 'checking';
  const action = preview ? 'Remove' : 'Delete';
  const actionLabel = `${action} ${cardCountLabel(targets.length)}`;
  const single = targets.length === 1;
  const confirmationLabel = single ? `${action} card` : actionLabel;
  // A paste preview leaves cards out of an import, which isn't a deletion, so it keeps its own labels.
  const previewKeepLabel = single ? 'Keep card' : 'Keep cards';
  const keepLabel = preview ? previewKeepLabel : 'Keep';
  const deleteDescription = single
    ? 'This removes the card and its review progress.'
    : 'This removes the selected cards and their review progress.';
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
    if (view === 'confirm' && !blocked) setView(from);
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
      descriptionId={view === 'confirm' ? `${descriptionId}${restoreNoteId}` : undefined}
      view={view}
      onBack={back}
      onCloseGesture={onClose}
      saving={saving || checking}
    >
      {view === 'menu' && (
        <>
          <h2 id={titleId} className="sr-only">
            Card actions
          </h2>
          <div className="flex items-center justify-between gap-3 pb-2 pl-2">
            <p className="min-w-0 text-body font-bold tracking-tight wrap-anywhere">{questionOf(menuCard)}</p>
            <DeckActionCloseButton label="Close card actions" onClose={onClose} />
          </div>
          {menuCard && (
            <>
              <ActionGroup>
                <ActionRow icon={Pencil} label="Edit card" onClick={() => onEdit(menuCard.id)} />
                <ActionRow icon={SquareCheck} label="Select more" onClick={() => setView('select')} />
              </ActionGroup>
              <ActionGroup>
                <ActionRow
                  icon={Trash2}
                  label={preview ? 'Remove from import' : 'Delete card'}
                  destructive
                  onClick={() => (preview ? onRemove([menuCard.id]) : confirm('menu'))}
                />
              </ActionGroup>
            </>
          )}
        </>
      )}
      {view === 'select' && (
        <CardSelection
          titleId={titleId}
          cards={cards}
          scope={scope}
          matchingOnly={matchingOnly}
          selected={selected}
          selectedCount={targets.length}
          actionLabel={targets.length ? actionLabel : action}
          onToggle={toggle}
          onSelectionChange={setSelected}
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
          cancel={{
            label: blocked ? 'Close' : keepLabel,
            disabled: saving || checking,
            onClick: back,
          }}
          confirmAction={
            <FocusKeepingButton
              unavailable={saving || blocked || targets.length !== selected.size || targets.length === 0}
              onClick={() => onRemove(targets.map(({ id }) => id))}
              className={preview ? destructiveGlassOutlineButton : destructiveChoiceButton}
            >
              {!preview && <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />}
              {deleteButtonLabel(saving, Boolean(preview), confirmationLabel)}
            </FocusKeepingButton>
          }
        >
          {!preview && <DeckUndoWindow id={undoWindowId} many={!single} />}
          <CardDeletionProblem state={writeState} checkState={checkState} onCheck={onCheck} />
        </ConfirmationDialogContent>
      )}
    </DeckActionModal>
  );
}

function CardSelection({
  titleId,
  cards,
  scope,
  matchingOnly,
  selected,
  selectedCount,
  actionLabel,
  onToggle,
  onSelectionChange,
  onClose,
  onConfirm,
}: Readonly<{
  titleId: string;
  cards: readonly CardActionItem[];
  scope?: SelectionScope;
  matchingOnly?: boolean;
  selected: ReadonlySet<string>;
  selectedCount: number;
  actionLabel: string;
  onToggle: (id: string, checked: boolean) => void;
  onSelectionChange: (selected: Set<string>) => void;
  onClose: () => void;
  onConfirm: () => void;
}>) {
  return (
    <BulkSelectionLayout
      headingId={titleId}
      title="Select cards"
      selectedCount={selectedCount}
      totalCount={cards.length}
      closeLabel="Close selection"
      onClose={onClose}
      actions={
        <button
          type="button"
          disabled={selectedCount === 0}
          onClick={onConfirm}
          className={`${destructiveGlassOutlineButton} disabled:text-muted`}
        >
          {actionLabel}
        </button>
      }
    >
      <BulkSelectAll
        items={cards}
        selected={selected}
        noun="card"
        scope={scope}
        matching={matchingOnly}
        onSelectionChange={onSelectionChange}
      />
      <fieldset aria-labelledby={titleId} className={`card-selection-list min-w-0 ${bulkSelectionRows}`}>
        {cards.map((card) => (
          <CardSelectionRow key={card.id} card={card} checked={selected.has(card.id)} onToggle={onToggle} />
        ))}
      </fieldset>
    </BulkSelectionLayout>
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
    <label className={`${bulkSelectionRow} py-2`}>
      <span className="min-w-0 text-body font-semibold wrap-anywhere">{questionOf(card)}</span>
      <SelectionCheckbox checked={checked} onChange={(value) => onToggle(card.id, value)} />
    </label>
  );
});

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
          <button
            type="button"
            className={`${secondaryButton} mt-2`}
            onClick={(event) => {
              focusDialogStart(event.currentTarget);
              onCheck?.();
            }}
          >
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

function deleteButtonLabel(saving: boolean, preview: boolean, previewLabel: string) {
  if (saving) return 'Deleting…';
  return preview ? previewLabel : 'Delete';
}

function questionOf(card: CardActionItem | undefined) {
  return card?.question.trim() || 'Card without a question';
}
