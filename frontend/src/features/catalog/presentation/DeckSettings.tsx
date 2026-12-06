import { randomUuid } from '../../../shared/randomUuid';
import { useRef, type Ref } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useOutletContext } from 'react-router';
import type { Deck, DeckDeletion } from '../application/decks';
import { InlineDeckDelete } from './InlineDeckDelete';
import { SettingsPaneHeading } from './CardBrowserParts';
import type { LibraryBrowsing } from './LibraryBrowsingLayout';
import { useDeckGateway } from './DeckProvider';
import { DeckTitleForm } from './DeckTitleForm';
import { DeckWriteProblem } from './DeckWriteProblem';
import { ReviewSettings } from './ReviewSettings';
import { useDeckDraftGuard } from './UnsavedDeckChanges';
import { useDeckWrite, type DeckWriteState } from './useDecks';
import { LIBRARY_PATH } from '../../../shared/navigation/paths';
import { useIsCurrentWorkspaceEntry } from '../../../shared/navigation/WorkspaceRouter';
import { checkDeckDeletion, requestDeckDeletion, recordDeckDeletion } from './DeckUndoNotices';
import { sessionSnapshot } from '../../../shared/navigation/sessionChanges';
import { useStillMounted } from '../../../shared/ui/useStillMounted';

type DeckSettingsProps = {
  deck: Deck;
  initialTitle: string;
  titleDraft: string;
  onTitleDraftChange: (title: string) => void;
  headingRef: Ref<HTMLHeadingElement>;
  archiveState: DeckWriteState;
  onArchiveChange: (archived: boolean) => Promise<void>;
  onChanged: (message: string) => void;
  onClose?: () => void;
};

export function DeckSettings({
  deck,
  initialTitle,
  titleDraft,
  onTitleDraftChange,
  headingRef,
  archiveState,
  onArchiveChange,
  onChanged,
  onClose,
}: Readonly<DeckSettingsProps>) {
  const drafts = useDeckDraftGuard();
  const gateway = useDeckGateway();
  const navigate = useNavigate();
  const isCurrentWorkspaceEntry = useIsCurrentWorkspaceEntry();
  const { username } = useOutletContext<LibraryBrowsing>();
  const renameWrite = useDeckWrite({ username });
  const deleteWrite = useDeckWrite({ username, reconcileUnknown: reconcileDeletion, refreshBeforeReconcile: false });
  const client = useQueryClient();
  const deletionRequest = useRef<string | null>(null);
  const stillOnSettings = useStillMounted();

  const pendingDeletion = useRef<{ key: string; session: string } | null>(null);

  async function confirmDeleted(deletion: DeckDeletion, session: string) {
    await recordDeckDeletion(client, username, deletion, session);
    // Undo recovery can remove the editor while the deleted deck is still the current page.
    if (sessionSnapshot() !== session || !isCurrentWorkspaceEntry()) return;
    if (deletion.restored) {
      if (stillOnSettings.current) onChanged('Deletion already undone.');
    } else {
      drafts.clear();
      void navigate({ pathname: LIBRARY_PATH, search: '?shelf=decks' }, { replace: true });
    }
  }

  async function reconcileDeletion() {
    const operation = pendingDeletion.current;
    if (operation?.session !== sessionSnapshot()) return false;
    try {
      const { undoableDeletions } = await checkDeckDeletion(client, gateway, username);
      const receipt = undoableDeletions.find((deletion) => deletion.requestId === operation.key);
      if (!receipt) return false;
      await confirmDeleted(receipt, operation.session);
      await deleteWrite.refresh();
      return true;
    } catch {
      return false;
    }
  }

  function changeArchiveStatus() {
    const save = () => void onArchiveChange(!deck.archived);
    if (drafts.hasDrafts()) drafts.confirm(save);
    else save();
  }

  return (
    <fieldset
      className="min-w-0"
      disabled={archiveState.status === 'saving' || renameWrite.saving || deleteWrite.saving}
      aria-labelledby="deck-settings-title"
    >
      <SettingsPaneHeading
        id="deck-settings-title"
        headingRef={headingRef}
        title="Deck settings"
        closeLabel="Close deck settings"
        onClose={onClose}
      />
      <div className="mt-6">
        <DeckTitleForm
          title={titleDraft}
          onTitleChange={onTitleDraftChange}
          saveOnlyWhenChanged
          prepareWrite={gateway.prepareWrite}
          initialTitle={initialTitle}
          saveLabel="Save name"
          saving={renameWrite.saving}
          problem={<DeckWriteProblem state={renameWrite.state} namingDeck />}
          onSave={(title) =>
            void renameWrite.run(
              () => gateway.rename(deck.id, title, initialTitle),
              () => onChanged('Deck renamed.'),
            )
          }
        />
      </div>
      <ReviewSettings collection="deck" paused={deck.archived} onToggle={changeArchiveStatus}>
        <DeckWriteProblem state={archiveState} />
      </ReviewSettings>
      <InlineDeckDelete
        deck={deck}
        deleting={deleteWrite.saving}
        deleteBlocked={
          deleteWrite.state.status === 'failed' &&
          ['stale-deck', 'not-found', 'outdated'].includes(deleteWrite.state.reason)
        }
        problem={<DeckWriteProblem state={deleteWrite.state} />}
        onOpen={() => {
          deletionRequest.current ??= randomUuid();
          gateway.prepareWrite();
          deleteWrite.clearProblem();
        }}
        onDelete={(target) => {
          const requestId = (deletionRequest.current ??= randomUuid());
          const session = sessionSnapshot();
          void deleteWrite
            .run(
              () => {
                pendingDeletion.current = { key: requestId, session };
                return requestDeckDeletion(gateway, username, [target], requestId, session);
              },
              (deletion) => confirmDeleted(deletion, session),
            )
            .finally(() => {
              pendingDeletion.current = null;
            });
        }}
      />
    </fieldset>
  );
}
