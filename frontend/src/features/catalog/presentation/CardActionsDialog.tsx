import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineWarning, ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useToastFeedback } from '../../../shared/ui/useToastFeedback';
import { Pencil, SquareCheck, Trash2 } from 'lucide-react';
import { useCallback, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  DeckFailure,
  type CardDeletion,
  type CardDeletionTarget,
  type DeckCard,
  type DeckCardQuery,
} from '../application/decks';
import { inDeckOrder } from '../application/practicePlan';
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
import { ConfirmationDialogContent } from '../../../shared/ui/ConfirmationDialogContent';
import { BulkSelectionLayout } from './BulkSelectionParts';
import { CardSelectionRows, questionOf, type CardActionItem, type CardSelectionProps } from './CardSelectionRows';
import { liftCard, type LiftedCard } from './cardLift';
import { DeckCardSelection } from './DeckCardSelection';
import { ActionGroup, ActionRow } from './ActionRows';
import { DeckActionCloseButton, DeckActionModal, focusDialogStart } from '../../../shared/ui/DeckActionModal';
import { DeckWriteProblem } from './DeckWriteProblem';
import { useDeckGateway } from './DeckProvider';
import { removeCachedCards, useDeckWrite, type DeckWriteState } from './useDecks';

export type CardActionOpening = { id: string | null; trigger: HTMLElement };

type BaseActions = Readonly<{
  onClose: () => void;
}>;

type DeckActions = BaseActions &
  Readonly<{
    preview?: false;
    username: string;
    deckId: string;
    cardCount: number;
    /** The cards the deck page shows, which the checklist starts from. */
    shownCards: DeckCardQuery;
    opening: Readonly<{ card: DeckCard | null; trigger: HTMLElement }>;
    findAdjacentCard: (id: string) => string | null;
    onEdit: (card: DeckCard) => void;
    onRemove: (ids: readonly string[], adjacentCardId: string | null, deletion?: CardDeletion | null) => void;
  }>;

type PreviewActions = BaseActions &
  Readonly<{
    preview: true;
    opening: CardActionOpening;
    onEdit: (id: string) => void;
    onRemove: (ids: readonly string[]) => void;
    cards: readonly CardActionItem[];
    matchingOnly?: boolean;
  }>;

export type CardActionsProps = DeckActions | PreviewActions;

export default function CardActions(props: CardActionsProps) {
  return props.preview ? <PreviewCardActions {...props} /> : <DeckCardActions {...props} />;
}

function PreviewCardActions({ cards, opening, matchingOnly, onEdit, onRemove, onClose }: PreviewActions) {
  const heldCard = cards.find((card) => card.id === opening.id) ?? null;
  return (
    <CardActionsDialog
      preview
      heldCard={heldCard}
      inListOrder={(picked) => cards.filter((card) => picked.has(card.id))}
      renderSelection={(selection) => <PreviewCardSelection {...selection} cards={cards} matchingOnly={matchingOnly} />}
      onEdit={(card) => onEdit(card.id)}
      onRemove={(picked) => onRemove(picked.map(({ id }) => id))}
      onClose={onClose}
    />
  );
}

type CheckState = 'idle' | 'checking' | 'unavailable' | 'changed' | 'unchanged' | 'signed-out' | 'outdated';

function failedDeletionCheckState(error: unknown): CheckState {
  if (!(error instanceof DeckFailure)) return 'unavailable';
  if (error.reason === 'signed-out' || error.reason === 'outdated') return error.reason;
  return error.reason === 'not-found' ? 'changed' : 'unavailable';
}

function DeckCardActions({
  username,
  deckId,
  cardCount,
  shownCards,
  opening,
  findAdjacentCard,
  onEdit,
  onRemove,
  onClose,
}: DeckActions) {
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
      if (stillMounted.current) onClose();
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

  function remove(picked: readonly DeckCard[]) {
    if (write.saving || checking.current || blockDeletion(checkState, write.state)) return;
    const targets = picked.map(({ id, contentVersion }) => ({ id, contentVersion }));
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
      heldCard={opening.card}
      liftedFrom={opening.trigger}
      inListOrder={cardsInDeckOrder}
      renderSelection={(selection) => (
        <DeckCardSelection
          {...selection}
          username={username}
          deckId={deckId}
          cardCount={cardCount}
          shownCards={shownCards}
        />
      )}
      onEdit={onEdit}
      onRemove={remove}
      onClose={onClose}
      onConfirmOpen={prepareDelete}
      writeState={write.state}
      checkState={checkState}
      onCheck={() => void checkResult()}
    />
  );
}

function cardsInDeckOrder(picked: ReadonlyMap<string, DeckCard>) {
  return inDeckOrder(picked.keys()).flatMap((id) => picked.get(id) ?? []);
}

type DialogProps<Card extends CardActionItem> = Readonly<{
  /** The card whose menu opens. Without one, the dialog opens on the checklist. */
  heldCard: Card | null;
  liftedFrom?: HTMLElement;
  preview?: boolean;
  inListOrder: (picked: ReadonlyMap<string, Card>) => readonly Card[];
  renderSelection: (selection: CardSelectionProps<Card>) => ReactNode;
  onEdit: (card: Card) => void;
  onRemove: (cards: readonly Card[]) => void;
  onClose: () => void;
  onConfirmOpen?: () => void;
  writeState?: DeckWriteState;
  checkState?: CheckState;
  onCheck?: () => void;
}>;

function CardActionsDialog<Card extends CardActionItem>({
  heldCard,
  liftedFrom,
  preview,
  inListOrder,
  renderSelection,
  onEdit,
  onRemove,
  onClose: closeDialog,
  onConfirmOpen,
  writeState,
  checkState = 'idle',
  onCheck,
}: DialogProps<Card>) {
  const titleId = useId();
  const descriptionId = useId();
  const undoWindowId = useId();
  const [menuCard] = useState(heldCard);
  const [view, setView] = useState<'menu' | 'select' | 'confirm'>(menuCard ? 'menu' : 'select');
  const [choseSeveral, setChoseSeveral] = useState(!menuCard);
  const [picked, setPicked] = useState<ReadonlyMap<string, Card>>(
    () => new Map(menuCard ? [[menuCard.id, menuCard]] : []),
  );
  const [lift, setLift] = useState<LiftedCard | null>(null);
  const restoreNoteId = preview ? '' : ` ${undoWindowId}`;
  const targets = inListOrder(picked);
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
    ? 'This removes the card and its study progress.'
    : 'This removes the selected cards and their study progress.';
  const removeDescription = single
    ? 'This card will be left out of this import. You can undo this.'
    : 'These cards will be left out of this import. You can undo this.';

  function confirm() {
    onConfirmOpen?.();
    setView('confirm');
  }

  function onClose() {
    lift?.putBack();
    closeDialog();
  }

  function back() {
    if (saving || checking) return;
    if (view === 'confirm' && choseSeveral && !blocked) setView('select');
    else onClose();
  }

  const pick = useCallback((card: Card, checked: boolean) => {
    setPicked((previous) => {
      const next = new Map(previous);
      if (checked) next.set(card.id, card);
      else next.delete(card.id);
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
      {view === 'menu' && menuCard && (
        <CardMenu
          titleId={titleId}
          question={questionOf(menuCard)}
          liftedFrom={liftedFrom}
          onLift={setLift}
          deleteLabel={preview ? 'Remove from import' : 'Delete card'}
          onEdit={() => onEdit(menuCard)}
          onSelectMore={() => {
            setChoseSeveral(true);
            setView('select');
          }}
          onDelete={() => (preview ? onRemove([menuCard]) : confirm())}
          onClose={onClose}
        />
      )}
      {view === 'select' &&
        renderSelection({
          titleId,
          picked,
          onPick: pick,
          onPickedChange: setPicked,
          onClose,
          actions: (
            <button
              type="button"
              disabled={targets.length === 0}
              onClick={confirm}
              className={destructiveGlassOutlineButton}
            >
              {targets.length ? actionLabel : action}
            </button>
          ),
        })}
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
          busy={saving || checking}
          confirmAction={
            <FocusKeepingButton
              unavailable={saving || blocked || targets.length !== picked.size || targets.length === 0}
              onClick={() => onRemove(targets)}
              className={preview ? destructiveGlassOutlineButton : destructiveChoiceButton}
            >
              {!preview && <Trash2 aria-hidden="true" className="size-5 shrink-0" />}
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

type CardMenuProps = Readonly<{
  titleId: string;
  question: string;
  liftedFrom?: HTMLElement;
  onLift: (lift: LiftedCard) => void;
  deleteLabel: string;
  onEdit: () => void;
  onSelectMore: () => void;
  onDelete: () => void;
  onClose: () => void;
}>;

function CardMenu({
  titleId,
  question,
  liftedFrom,
  onLift,
  deleteLabel,
  onEdit,
  onSelectMore,
  onDelete,
  onClose,
}: CardMenuProps) {
  return (
    <>
      <h2 id={titleId} className="sr-only">
        Card actions
      </h2>
      <div className={`flex items-center justify-between gap-3 pb-2 ${liftedFrom ? '' : 'pl-2'}`}>
        {liftedFrom ? (
          <LiftedQuestion row={liftedFrom} onLift={onLift}>
            {question}
          </LiftedQuestion>
        ) : (
          <p className="min-w-0 text-body font-bold tracking-tight wrap-anywhere">{question}</p>
        )}
        <DeckActionCloseButton label="Close card actions" onClose={onClose} />
      </div>
      <div className="dialog-scroll">
        <ActionGroup>
          <ActionRow icon={Pencil} label="Edit card" onClick={onEdit} />
          <ActionRow icon={SquareCheck} label="Select more" onClick={onSelectMore} />
        </ActionGroup>
        <ActionGroup>
          <ActionRow icon={Trash2} label={deleteLabel} destructive onClick={onDelete} />
        </ActionGroup>
      </div>
    </>
  );
}

/** The title of a held card's menu is the card itself, lifted from its row. */
function LiftedQuestion({
  row,
  onLift,
  children,
}: Readonly<{ row: HTMLElement; onLift: (lift: LiftedCard) => void; children: string }>) {
  const title = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!title.current) return;
    const lifted = liftCard(row, title.current);
    onLift(lifted);
    return lifted.release;
  }, [onLift, row]);
  return (
    <div ref={title} className="action-group lifted-card text-body font-semibold wrap-anywhere">
      <p className="line-clamp-3">{children}</p>
    </div>
  );
}

function PreviewCardSelection({
  titleId,
  cards,
  matchingOnly,
  picked,
  onPick,
  onPickedChange,
  onClose,
  actions,
}: CardSelectionProps<CardActionItem> & Readonly<{ cards: readonly CardActionItem[]; matchingOnly?: boolean }>) {
  return (
    <BulkSelectionLayout
      headingId={titleId}
      title="Select cards"
      selectedCount={cards.filter(({ id }) => picked.has(id)).length}
      totalCount={cards.length}
      closeLabel="Close selection"
      onClose={onClose}
      actions={actions}
    >
      <CardSelectionRows
        titleId={titleId}
        cards={cards}
        matchingOnly={matchingOnly}
        picked={picked}
        onPick={onPick}
        onPickedChange={onPickedChange}
      />
    </BulkSelectionLayout>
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
      <div className="mt-3">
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
      <ProblemMessage className="mt-3">
        A selected card changed. Close this dialog and check the cards before deleting.
      </ProblemMessage>
    );
  }
  return state && <DeckWriteProblem state={state} />;
}

function deleteButtonLabel(saving: boolean, preview: boolean, previewLabel: string) {
  if (saving) return 'Deleting…';
  return preview ? previewLabel : 'Delete';
}
