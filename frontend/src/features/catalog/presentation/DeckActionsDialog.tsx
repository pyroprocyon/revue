import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { randomUuid } from '../../../shared/randomUuid';
import { InlineStatusNotice } from '../../../shared/ui/InlineRetryPanel';
import { Pause, Pencil, Play, Trash2 } from 'lucide-react';
import { useId, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { DeckFailure, storedDeckTitle, type BulkDeckAction, type Deck, type DeckList } from '../application/decks';
import { deckKeys } from '../../../shared/cache/queryKeys';
import {
  indigoGlassButton,
  confirmationChoiceButton,
  destructiveGlassOutlineButton,
  secondaryButton,
} from '../../../shared/ui/buttonStyles';
import { useStillMounted } from '../../../shared/ui/useStillMounted';
import { ConfirmationDialogContent } from '../../../shared/ui/ConfirmationDialogContent';
import { ActionGroup, ActionRow } from './ActionRows';
import { CollectionActionMenu, CollectionSelection } from './CollectionActionViews';
import { DeckActionCloseButton, DeckActionModal, focusDialogStart } from '../../../shared/ui/DeckActionModal';
import { DeckTitleForm } from './DeckTitleForm';
import { DeckUndoWindow } from './DeckUndoWindow';
import { DeckWriteProblem } from './DeckWriteProblem';
import { useDeckGateway } from './DeckProvider';
import { useDeckDraftGuard } from './UnsavedDeckChanges';
import { useDeckWrite, type DeckWriteState } from './useDecks';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { requestDeckDeletion, recordDeckDeletion } from './DeckUndoNotices';

const actions = {
  PAUSE: { label: 'Pause', busy: 'Pausing…', past: 'Paused', icon: Pause, buttonStyle: indigoGlassButton },
  RESUME: { label: 'Resume', busy: 'Resuming…', past: 'Resumed', icon: Play, buttonStyle: secondaryButton },
  DELETE: { label: 'Delete', busy: 'Deleting…', past: 'Deleted', buttonStyle: destructiveGlassOutlineButton },
} as const;

type View =
  | { kind: 'menu' | 'select' }
  | { kind: 'rename'; originalTitle: string }
  | { kind: 'confirm'; action: BulkDeckAction; targets: readonly Deck[]; requestId: string };

export type DeckActionsDialogProps = Readonly<{
  deck: Deck | null;
  latestDeck?: Deck;
  choices: readonly Deck[];
  matching: boolean;
  username: string;
  onClose: () => void;
  onChanged: (notice: string) => void;
  readNeedsCheck: boolean;
}>;

export function DeckActionsDialog({
  deck,
  latestDeck,
  choices,
  matching,
  username,
  onClose,
  onChanged,
  readNeedsCheck,
}: DeckActionsDialogProps) {
  const startView = deck ? 'menu' : 'select';
  const [view, setView] = useState<View>({ kind: startView });
  const [titleDraft, setTitleDraft] = useState(deck?.title ?? '');
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [reconciliation, setReconciliation] = useState<'ready' | 'checking' | 'failed' | 'signed-out' | 'outdated'>(
    'ready',
  );
  const headingId = useId();
  const descriptionId = useId();
  const drafts = useDeckDraftGuard();
  const gateway = useDeckGateway();
  const client = useQueryClient();
  const stillMounted = useStillMounted();
  const write = useDeckWrite({ username, reconcileUnknown: reconcileWrite });
  const chosenDecks = choices.filter(({ id }) => selected.has(id));
  const canActOnDeck = choices.some(({ id }) => id === deck?.id);
  const menuDeck = latestDeck ?? deck;
  const reviewAction = reviewActionFor(choices[0] ?? menuDeck);
  const checking = reconciliation === 'checking';
  const staleDeck = write.state.status === 'failed' && write.state.reason === 'stale-deck';
  const displayedWrite: DeckWriteState =
    reconciliation === 'signed-out' || reconciliation === 'outdated'
      ? { status: 'failed', reason: reconciliation }
      : write.state;
  const outdated = displayedWrite.status === 'failed' && displayedWrite.reason === 'outdated';
  const checkRequired = reconciliation === 'failed' || readNeedsCheck;
  const renameChanged = view.kind === 'rename' && latestDeck?.title !== view.originalTitle;
  const nameIsSaved = renameChanged && latestDeck?.title === storedDeckTitle(titleDraft);
  const renameBlocked = !canActOnDeck || renameChanged || checkRequired || staleDeck || outdated;
  const deckNoLongerInView = !canActOnDeck && !renameChanged;

  async function checkLibrary() {
    setReconciliation('checking');
    const queryKey = deckKeys.list(username);
    try {
      await client.cancelQueries({ queryKey });
      const rows = await client.query({
        queryKey,
        queryFn: ({ signal }) => gateway.list(username, signal),
        staleTime: 0,
        retry: false,
        networkMode: 'always',
      });
      setReconciliation('ready');
      return rows;
    } catch (error) {
      const reason = error instanceof DeckFailure ? error.reason : 'unknown';
      setReconciliation(reason === 'signed-out' || reason === 'outdated' ? reason : 'failed');
    }
  }

  function backToStart() {
    write.clearProblem();
    setView({ kind: startView });
  }

  function openConfirmation(action: BulkDeckAction, targets: readonly Deck[]) {
    write.clearProblem();
    gateway.prepareWrite();
    setView({ kind: 'confirm', action, targets, requestId: randomUuid() });
  }

  function back() {
    if (write.saving || checking) return;
    if (view.kind === 'confirm') backToStart();
    else if (view.kind === 'rename') {
      if (drafts.hasDrafts()) drafts.confirm(backToStart);
      else backToStart();
    } else {
      onClose();
    }
  }

  async function updateLibrary(update: (previous: Deck[]) => Deck[], notice: string) {
    const queryKey = deckKeys.list(username);
    await client.cancelQueries({ queryKey });
    client.setQueryData<DeckList>(queryKey, (previous) =>
      previous?.items ? { ...previous, items: update(previous.items) } : previous,
    );
    finish(notice);
  }

  function finish(notice: string) {
    if (!stillMounted.current) return;
    onChanged(notice);
    onClose();
  }

  function rename(title: string, saved: () => void) {
    if (!deck || checking || renameBlocked || view.kind !== 'rename') return;
    const { originalTitle } = view;
    void write.run(
      () => gateway.rename(deck.id, title, originalTitle),
      (renamed) => {
        saved();
        return updateLibrary(
          (decks) => decks.map((item) => (item.id === renamed.id ? renamed : item)),
          'Deck renamed.',
        );
      },
    );
  }

  const selectionChanged =
    staleDeck ||
    (view.kind === 'confirm' &&
      view.targets.some(
        (target) =>
          !choices.some(
            ({ id, title, archived }) => id === target.id && title === target.title && archived === target.archived,
          ),
      ));

  async function reconcileWrite() {
    const session = sessionSnapshot();
    const rows = await checkLibrary();
    if (!rows || view.kind !== 'confirm') return false;
    const { action, targets, requestId } = view;
    if (action === 'DELETE') {
      const receipt = rows.undoableDeletions.find((deletion) => deletion.requestId === requestId);
      if (!receipt) return false;
      await recordDeckDeletion(client, username, receipt, session);
      if (stillMounted.current && sessionSnapshot() === session) onClose();
      return true;
    }
    const latest = new Map(rows.items?.map((row) => [row.id, row]));
    const applied = targets.every((target) => {
      const current = latest.get(target.id);
      return current?.title === target.title && current.archived === (action === 'PAUSE');
    });
    if (applied) finish(deckActionNotice(action, targets));
    return applied;
  }

  function recheck() {
    if (write.state.status === 'failed' && write.state.reason === 'unknown') {
      void reconcileWrite();
    } else {
      void checkLibrary();
    }
  }

  function confirm() {
    if (view.kind !== 'confirm' || selectionChanged || checking || checkRequired || outdated) return;
    const { action, targets, requestId } = view;
    const selection = targets.map(({ id, title, archived }) => ({ id, title, archived }));
    if (action === 'DELETE') {
      const session = sessionSnapshot();
      void write.run(
        () => {
          return requestDeckDeletion(gateway, username, selection, requestId, session);
        },
        async (deletion) => {
          await recordDeckDeletion(client, username, deletion, session);
          if (!stillMounted.current || sessionSnapshot() !== session) return;
          if (deletion.restored) finish('Deletion already undone.');
          else if (deletion.expiresAt <= Date.now()) finish(deckActionNotice(action, targets));
          else onClose();
        },
      );
      return;
    }
    const ids = new Set(targets.map(({ id }) => id));
    const archived = action === 'PAUSE';
    const notice = deckActionNotice(action, targets);
    function update(decks: Deck[]) {
      return decks.map((item) => (ids.has(item.id) ? { ...item, archived } : item));
    }
    void write.run(
      () => gateway.applyBulkAction(selection, action),
      () => updateLibrary(update, notice),
    );
  }

  const checkProblem = checkRequired && !checking && !outdated && (
    <div className="grid gap-2 rounded-inset bg-subtle p-3 text-label">
      <p>Check your Library before trying again.</p>
      <button
        type="button"
        className={secondaryButton}
        onClick={(event) => {
          focusDialogStart(event.currentTarget);
          recheck();
        }}
      >
        Check Library
      </button>
    </div>
  );

  const undoWindowId = `${descriptionId}-undo-window`;
  const confirmationDescriptions = {
    PAUSE: descriptionId,
    RESUME: descriptionId,
    DELETE: `${descriptionId} ${undoWindowId}`,
  };

  return (
    <DeckActionModal
      headingId={headingId}
      descriptionId={view.kind === 'confirm' ? confirmationDescriptions[view.action] : undefined}
      view={nameIsSaved ? 'renamed' : view.kind}
      onBack={back}
      onCloseGesture={onClose}
      saving={write.saving || checking}
    >
      {view.kind === 'menu' && menuDeck && (
        <CollectionActionMenu
          item={menuDeck}
          headingId={headingId}
          closeLabel="Close deck actions"
          onClose={onClose}
          available={canActOnDeck}
          unavailableMessage="This deck is no longer in this view."
        >
          <ActionGroup disabled={!canActOnDeck}>
            <ActionRow
              icon={Pencil}
              label="Rename"
              onClick={() => {
                write.clearProblem();
                setTitleDraft(menuDeck.title);
                setView({ kind: 'rename', originalTitle: menuDeck.title });
              }}
            />
            <ActionRow
              icon={actions[reviewAction].icon}
              label={actions[reviewAction].label}
              onClick={() => openConfirmation(reviewAction, [menuDeck])}
            />
          </ActionGroup>
          <ActionGroup disabled={!canActOnDeck}>
            <ActionRow
              icon={Trash2}
              label="Delete"
              destructive
              onClick={() => openConfirmation('DELETE', [menuDeck])}
            />
          </ActionGroup>
        </CollectionActionMenu>
      )}
      {view.kind === 'rename' && (
        <>
          <h2
            id={headingId}
            tabIndex={-1}
            data-deck-dialog-focus={nameIsSaved ? undefined : ''}
            className="mb-4 text-section font-bold"
          >
            Rename deck
          </h2>
          {nameIsSaved ? (
            <>
              <output className="block text-body">This deck is now named “{latestDeck.title}”.</output>
              <div className="mt-4">
                <DeckActionCloseButton label="Close rename confirmation" onClose={onClose} />
              </div>
            </>
          ) : (
            <div className="dialog-scroll">
              {renameChanged && (
                <output className="mb-3 block text-label text-muted">
                  {latestDeck
                    ? 'The name changed. Reopen Rename to use the latest name.'
                    : 'This deck is no longer in your Library.'}
                </output>
              )}
              {deckNoLongerInView && (
                <output className="mb-3 block text-label text-muted">This deck is no longer in this view.</output>
              )}
              <DeckTitleForm
                title={titleDraft}
                onTitleChange={setTitleDraft}
                initialTitle={view.originalTitle}
                saveOnlyWhenChanged
                saveDisabled={renameBlocked}
                saveLabel="Save"
                saving={write.saving || checking}
                prepareWrite={gateway.prepareWrite}
                problem={<DeckWriteProblem state={displayedWrite} namingDeck />}
                onSave={rename}
                onCancel={backToStart}
              />
              {checkProblem}
            </div>
          )}
        </>
      )}
      {view.kind === 'select' && (
        <CollectionSelection
          headingId={headingId}
          title="Select decks"
          closeLabel="Close deck selection"
          onClose={onClose}
          legend="Your decks in this view"
          emptyMessage="No decks in this view."
          choices={choices}
          selected={selected}
          selectedCount={chosenDecks.length}
          noun="deck"
          scope="view"
          matching={matching}
          onSelectionChange={setSelected}
          includeCardCountInLabel
        >
          <button
            type="button"
            className={actions.DELETE.buttonStyle}
            disabled={chosenDecks.length === 0}
            onClick={() => openConfirmation('DELETE', chosenDecks)}
          >
            <Trash2 aria-hidden="true" className="size-4 shrink-0" /> Delete
          </button>
          <button
            type="button"
            className={actions[reviewAction].buttonStyle}
            disabled={chosenDecks.length === 0}
            onClick={() => openConfirmation(reviewAction, chosenDecks)}
          >
            <ReviewActionIcon action={reviewAction} /> {actions[reviewAction].label}
          </button>
        </CollectionSelection>
      )}
      {view.kind === 'confirm' && (
        <DeckActionConfirmation
          action={view.action}
          decks={view.targets}
          headingId={headingId}
          descriptionId={descriptionId}
          undoWindowId={undoWindowId}
          saving={write.saving || checking}
          checking={checking}
          checkRequired={checkRequired || outdated}
          selectionChanged={selectionChanged}
          onBack={back}
          onConfirm={confirm}
        >
          <DeckWriteProblem state={displayedWrite} />
          {checkProblem}
        </DeckActionConfirmation>
      )}
    </DeckActionModal>
  );
}

function deckActionNotice(action: BulkDeckAction, targets: readonly Deck[]) {
  const label = actions[action].past;
  if (targets.length > 1) return `${label} ${targets.length} decks.`;
  const removedCards = action === 'DELETE' ? ' and its cards' : '';
  return `${label} “${targets[0].title}”${removedCards}.`;
}

function reviewActionFor(deck: Deck | null) {
  return deck?.archived ? 'RESUME' : 'PAUSE';
}

function ReviewActionIcon({ action }: Readonly<{ action: 'PAUSE' | 'RESUME' }>) {
  const Icon = actions[action].icon;
  return <Icon aria-hidden="true" className="size-4 shrink-0" />;
}

function DeckActionConfirmation({
  action,
  decks,
  headingId,
  descriptionId,
  undoWindowId,
  saving,
  checking,
  checkRequired,
  selectionChanged,
  onBack,
  onConfirm,
  children,
}: Readonly<{
  action: BulkDeckAction;
  decks: readonly Deck[];
  headingId: string;
  descriptionId: string;
  undoWindowId: string;
  saving: boolean;
  checking: boolean;
  checkRequired: boolean;
  selectionChanged: boolean;
  onBack: () => void;
  onConfirm: () => void;
  children: React.ReactNode;
}>) {
  const single = decks.length === 1;
  const quantity = single ? 'deck' : `${decks.length} decks`;
  const label = `${actions[action].label} ${quantity}`;
  const busyLabel = checking ? 'Checking Library…' : actions[action].busy;
  const deleting = action === 'DELETE';
  const idleLabel = deleting ? actions.DELETE.label : label;
  const confirmLabel = saving ? busyLabel : idleLabel;
  const descriptions = {
    DELETE: single
      ? 'This removes the deck, its cards, and study progress.'
      : 'This removes the selected decks, their cards, and study progress.',
    PAUSE: single
      ? 'This deck stops appearing in Today. Its cards and study progress stay in Library.'
      : 'These decks stop appearing in Today. Their cards and study progress stay in Library.',
    RESUME: single
      ? 'This deck uses its saved schedule and appears in Today when cards are due.'
      : 'These decks use their saved schedules and appear in Today when cards are due.',
  };
  return (
    <ConfirmationDialogContent
      title={`${label}?`}
      titleId={headingId}
      description={descriptions[action]}
      descriptionId={descriptionId}
      items={decks.map(({ id, title }) => (
        <li key={id}>{title}</li>
      ))}
      cancel={{ label: deleting ? 'Keep' : 'Cancel', disabled: saving, onClick: onBack }}
      busy={saving}
      confirmAction={
        <FocusKeepingButton
          unavailable={saving || selectionChanged || checkRequired}
          className={`${actions[action].buttonStyle} ${confirmationChoiceButton}`}
          onClick={onConfirm}
        >
          {deleting && !saving && <Trash2 aria-hidden="true" className="size-5 shrink-0" />}
          {confirmLabel}
        </FocusKeepingButton>
      }
    >
      {deleting && <DeckUndoWindow id={undoWindowId} many={!single} />}
      <div className="mt-3 empty:hidden">
        {children}
        {selectionChanged && (
          <InlineStatusNotice>
            The Library changed. Go back and check which decks are still in this view.
          </InlineStatusNotice>
        )}
      </div>
    </ConfirmationDialogContent>
  );
}
