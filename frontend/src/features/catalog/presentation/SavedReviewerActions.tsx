import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineStatusNotice } from '../../../shared/ui/InlineRetryPanel';
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { Pause, Play, Trash2 } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useLocation } from 'react-router';
import {
  LibraryFailure,
  type LibraryPage,
  type SavedReviewerAction,
  savedReviewerTarget,
  type SavedReviewerTarget,
  type SavedSet,
} from '../application/library';
import { libraryKeys, reviewKeys } from '../../../shared/cache/queryKeys';
import { reloadPage } from '../../../shared/navigation/pageLoads';
import { SessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import {
  accentGlassButton,
  blueAccentButton,
  confirmationChoiceButton,
  destructiveChoiceButton,
  destructiveGlassOutlineButton,
  secondaryButton,
} from '../../../shared/ui/buttonStyles';
import { useStillMounted } from '../../../shared/ui/useStillMounted';
import { ConfirmationDialogContent } from '../../../shared/ui/ConfirmationDialogContent';
import { ActionGroup, ActionRow } from './ActionRows';
import { CollectionActionMenu, CollectionSelection } from './CollectionActionViews';
import { DeckActionModal } from './DeckActionModal';
import { useLibraryGateway } from './LibraryProvider';

const reviewActions = {
  PAUSE: { label: 'Pause', busy: 'Pausing…', past: 'Paused', icon: Pause },
  RESUME: { label: 'Resume', busy: 'Resuming…', past: 'Resumed', icon: Play },
  REMOVE: { label: 'Remove', busy: 'Removing…', past: 'Removed', icon: Trash2 },
} as const;

type Confirmation = { kind: 'confirm'; action: SavedReviewerAction; reviewers: SavedSet[] };
type View = { kind: 'menu' | 'select' } | Confirmation;
type WriteStatus = 'idle' | 'saving' | 'checking' | 'changed' | 'retry' | 'expired' | 'outdated' | 'signed-out';
type Write = { status: WriteStatus } | { status: 'needs-check'; afterWrite: boolean };

export type SavedReviewerActionsProps = Readonly<{
  reviewer: SavedSet | null;
  choices: SavedSet[];
  matching: boolean;
  paginated: boolean;
  username: string;
  readNeedsCheck: boolean;
  onClose: () => void;
  onChanged: (notice: string) => void;
}>;

function sameTarget(expected: SavedReviewerTarget, current?: SavedReviewerTarget) {
  return (
    current?.savedAt === expected.savedAt &&
    current.reviewsPaused === expected.reviewsPaused &&
    current.canSaveAgain === expected.canSaveAgain
  );
}

export function SavedReviewerActions({
  reviewer,
  choices,
  matching,
  paginated,
  username,
  readNeedsCheck,
  onClose,
  onChanged,
}: SavedReviewerActionsProps) {
  const startView = reviewer ? 'menu' : 'select';
  const [view, setView] = useState<View>({ kind: startView });
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [write, setWrite] = useState<Write>({ status: 'idle' });
  const heading = useId();
  const description = useId();
  const gateway = useLibraryGateway();
  const client = useQueryClient();
  const stillMounted = useStillMounted();
  const location = useLocation();
  const current = choices.find((item) => item.id === reviewer?.id);
  const chosen = choices.filter((item) => selected.has(item.id));
  const menuReviewer = current ?? reviewer;
  const pauseAction = (reviewer ?? choices[0])?.reviewsPaused ? 'RESUME' : 'PAUSE';
  const busy = write.status === 'saving' || write.status === 'checking';

  function openConfirmation(action: SavedReviewerAction, reviewers: SavedSet[]) {
    setWrite({ status: readNeedsCheck ? 'needs-check' : 'idle', afterWrite: false });
    setView({ kind: 'confirm', action, reviewers });
  }

  function back() {
    if (busy) return;
    if (view.kind === 'confirm') {
      setView({ kind: startView });
      setWrite({ status: 'idle' });
    } else onClose();
  }

  async function complete(confirmation: Confirmation) {
    await refreshReviewerReads(client, username, confirmation, true);
    if (!stillMounted.current) return;
    const { action, reviewers } = confirmation;
    const label = reviewActions[action].past;
    const subject = reviewers.length === 1 ? `“${reviewers[0].title}”` : `${reviewers.length} reviewers`;
    onChanged(`${label} ${subject}${action === 'REMOVE' ? ' from your Library. Your progress is kept.' : '.'}`);
    onClose();
  }

  function selectionChanged() {
    void client.invalidateQueries({ queryKey: libraryKeys.listsOf(username) });
    setWrite({ status: 'changed' });
  }

  function dismissed(confirmation: Confirmation, needsRefresh: boolean) {
    if (stillMounted.current) return false;
    if (needsRefresh) void refreshReviewerReads(client, username, confirmation, false);
    return true;
  }

  async function check(confirmation: Confirmation, afterWrite: boolean) {
    if (stillMounted.current) setWrite({ status: 'checking' });
    const expected = confirmation.reviewers.map(savedReviewerTarget);
    try {
      const rows = await gateway.actionTargets(
        username,
        expected.map(({ id }) => id),
      );
      const latest = new Map(rows.map((row) => [row.id, row]));
      if (afterWrite && expected.every((row) => hasEffect(confirmation.action, row, latest.get(row.id)))) {
        await complete(confirmation);
        return;
      }
      if (dismissed(confirmation, afterWrite)) return;
      if (expected.every((row) => sameTarget(row, latest.get(row.id)))) {
        setWrite({ status: afterWrite ? 'retry' : 'idle' });
      } else selectionChanged();
    } catch (error) {
      if (dismissed(confirmation, afterWrite)) return;
      const reason = error instanceof LibraryFailure ? error.reason : 'unknown';
      setWrite(
        reason === 'signed-out' || reason === 'outdated' ? { status: reason } : { status: 'needs-check', afterWrite },
      );
    }
  }

  async function confirm(confirmation: Confirmation) {
    setWrite({ status: 'saving' });
    try {
      await gateway.applyAction(confirmation.action, confirmation.reviewers.map(savedReviewerTarget));
      await complete(confirmation);
    } catch (error) {
      const reason = error instanceof LibraryFailure ? error.reason : 'unknown';
      if (reason === 'unknown') {
        await check(confirmation, true);
        return;
      }
      if (!stillMounted.current) return;
      if (reason === 'signed-out' || reason === 'outdated') setWrite({ status: reason });
      else if (reason === 'expired-form') setWrite({ status: 'expired' });
      else if (reason === 'selection-changed') selectionChanged();
      else await check(confirmation, true);
    }
  }

  if (write.status === 'signed-out') return <SessionExpiredRedirect returnTo={location.pathname + location.search} />;

  return (
    <DeckActionModal
      headingId={heading}
      descriptionId={view.kind === 'confirm' ? description : undefined}
      view={view.kind}
      onBack={back}
      onCloseGesture={onClose}
      saving={busy}
      saved
    >
      {view.kind === 'menu' && menuReviewer && (
        <CollectionActionMenu
          item={menuReviewer}
          headingId={heading}
          closeLabel="Close reviewer actions"
          onClose={back}
          available={Boolean(current)}
          unavailableMessage="This reviewer is no longer in this view."
        >
          <ActionGroup disabled={!current}>
            <ActionRow
              icon={reviewActions[pauseAction].icon}
              label={`${reviewActions[pauseAction].label} reviews`}
              onClick={() => current && openConfirmation(pauseAction, [current])}
            />
          </ActionGroup>
          <ActionGroup disabled={!current}>
            <ActionRow
              icon={Trash2}
              label="Remove from Library"
              destructive
              onClick={() => current && openConfirmation('REMOVE', [current])}
            />
          </ActionGroup>
        </CollectionActionMenu>
      )}
      {view.kind === 'select' && (
        <CollectionSelection
          headingId={heading}
          title="Select reviewers"
          closeLabel="Close reviewer selection"
          onClose={onClose}
          legend="Saved reviewers in this view"
          emptyMessage="No reviewers in this view."
          choices={choices}
          selected={selected}
          selectedCount={chosen.length}
          noun="reviewer"
          scope={paginated ? 'page' : 'view'}
          matching={matching}
          onSelectionChange={setSelected}
        >
          <button
            type="button"
            className={pauseAction === 'PAUSE' ? accentGlassButton : secondaryButton}
            disabled={!chosen.length}
            onClick={() => openConfirmation(pauseAction, chosen)}
          >
            <ActionIcon action={pauseAction} /> {reviewActions[pauseAction].label}
          </button>
          <button
            type="button"
            className={destructiveGlassOutlineButton}
            disabled={!chosen.length}
            onClick={() => openConfirmation('REMOVE', chosen)}
          >
            Remove
          </button>
        </CollectionSelection>
      )}
      {view.kind === 'confirm' && (
        <ReviewerConfirmation
          view={view}
          heading={heading}
          description={description}
          write={write}
          busy={busy}
          onBack={back}
          onConfirm={() => void confirm(view)}
          onCheck={() => void check(view, write.status === 'needs-check' && write.afterWrite)}
        />
      )}
    </DeckActionModal>
  );
}

function ActionIcon({ action }: Readonly<{ action: SavedReviewerAction }>) {
  const Icon = reviewActions[action].icon;
  return <Icon aria-hidden="true" className="size-4 shrink-0" />;
}

function ReviewerConfirmation({
  view,
  heading,
  description,
  write,
  busy,
  onBack,
  onConfirm,
  onCheck,
}: Readonly<{
  view: Confirmation;
  heading: string;
  description: string;
  write: Write;
  busy: boolean;
  onBack: () => void;
  onConfirm: () => void;
  onCheck: () => void;
}>) {
  const { action, reviewers } = view;
  const single = reviewers.length === 1;
  const removing = action === 'REMOVE';
  const subject = single ? 'This reviewer' : 'These reviewers';
  const targetLabel = single ? 'reviewer' : `${reviewers.length} reviewers`;
  const label = `${reviewActions[action].label} ${targetLabel}`;
  const copy = {
    PAUSE: `${subject} will leave Today. Your progress stays saved.`,
    RESUME: `${subject} will return to Today when cards are due.`,
    REMOVE: removalCopy(reviewers),
  };
  const messages = {
    'needs-check': 'Check your Library before trying again.',
    changed: 'The Library changed. Go back and check which reviewers are still in this view.',
    expired: 'Your sign-in changed in another tab, so nothing changed. Try again.',
    outdated: 'Reviewer actions are unavailable on this version of Revue.',
    retry: 'The changes haven’t gone through. You can try again.',
  } as const;
  const status = write.status;
  const message = status in messages ? messages[status as keyof typeof messages] : undefined;
  const busyLabel = status === 'checking' ? 'Checking Library…' : reviewActions[action].busy;
  const reviewButton = action === 'PAUSE' ? accentGlassButton : blueAccentButton;
  return (
    <ConfirmationDialogContent
      title={single && removing ? 'Remove from Library?' : `${label}?`}
      titleId={heading}
      description={copy[action]}
      descriptionId={description}
      items={reviewers.map((row) => (
        <li key={row.id}>
          {row.title}
          {removing && !savedReviewerTarget(row).canSaveAgain && (
            <span className="mt-1 block text-support font-semibold text-highlight-strong">Can’t be saved again</span>
          )}
        </li>
      ))}
      cancel={{ label: removing ? 'Keep' : 'Cancel', disabled: busy, onClick: onBack }}
      busy={busy}
      fillActions={!removing}
      confirmAction={
        <ReviewerConfirmationAction
          status={status}
          label={busy ? busyLabel : removeOr(removing, label)}
          busy={busy}
          buttonClassName={`${removing ? destructiveChoiceButton : reviewButton} ${confirmationChoiceButton}`}
          onCheck={onCheck}
          onConfirm={onConfirm}
        />
      }
    >
      {message && <InlineStatusNotice className="mt-3">{message}</InlineStatusNotice>}
    </ConfirmationDialogContent>
  );
}

function ReviewerConfirmationAction({
  status,
  label,
  busy,
  buttonClassName,
  onCheck,
  onConfirm,
}: Readonly<{
  status: Write['status'];
  label: ReactNode;
  busy: boolean;
  buttonClassName: string;
  onCheck: () => void;
  onConfirm: () => void;
}>) {
  if (status === 'needs-check' || status === 'outdated') {
    return (
      <FocusKeepingButton
        unavailable={false}
        className={secondaryButton}
        onClick={status === 'needs-check' ? onCheck : reloadPage}
      >
        {status === 'needs-check' ? 'Check Library' : 'Reload Revue'}
      </FocusKeepingButton>
    );
  }
  return (
    <FocusKeepingButton unavailable={busy || status === 'changed'} className={buttonClassName} onClick={onConfirm}>
      {label}
    </FocusKeepingButton>
  );
}

function removeOr(removing: boolean, label: string): ReactNode {
  if (!removing) return label;
  return (
    <>
      <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
      Remove
    </>
  );
}

function removalCopy(reviewers: readonly SavedSet[]) {
  if (reviewers.length > 1) return 'Your progress is kept.';
  return savedReviewerTarget(reviewers[0]).canSaveAgain
    ? 'Your progress is kept. You can save this reviewer again from its page.'
    : 'Your progress is kept. If you remove it, you won’t be able to save it again.';
}

function hasEffect(action: SavedReviewerAction, expected: SavedReviewerTarget, current?: SavedReviewerTarget) {
  if (action === 'REMOVE') return current === undefined;
  return current?.savedAt === expected.savedAt && current.reviewsPaused === (action === 'PAUSE');
}

async function refreshReviewerReads(
  client: QueryClient,
  username: string,
  confirmation: Confirmation,
  confirmed: boolean,
) {
  const { action, reviewers } = confirmation;
  const reads: (readonly unknown[])[] = [libraryKeys.listsOf(username), reviewKeys.today(username)];
  if (action === 'REMOVE') reads.push(libraryKeys.savedKeys(username));
  for (const { id } of reviewers) {
    reads.push(libraryKeys.detail(username, id), libraryKeys.cardPages(username, id));
    if (action === 'REMOVE') reads.push(libraryKeys.membership(id));
  }
  await Promise.all(reads.map((queryKey) => client.cancelQueries({ queryKey })));
  if (confirmed) updateReviewerCache(client, username, confirmation);
  for (const queryKey of reads) void client.invalidateQueries({ queryKey });
}

function updateReviewerCache(client: QueryClient, username: string, confirmation: Confirmation) {
  const { action, reviewers } = confirmation;
  const memberships = new Map(reviewers.map(({ id, savedAt }) => [id, savedAt]));
  const lists = { queryKey: libraryKeys.listsOf(username) };
  const removed = action === 'REMOVE';
  const paused = action === 'PAUSE';
  client.setQueriesData<LibraryPage>(lists, (page) => {
    if (!page) return page;
    const counts = page.counts && { ...page.counts };
    let updatedRows = 0;
    const items = page.items.filter((row) => {
      if (memberships.get(row.id) !== row.savedAt) return true;
      const wasPaused = Boolean(row.reviewsPaused);
      if (!removed && wasPaused === paused) return true;
      updatedRows++;
      if (counts) {
        counts[wasPaused ? 'paused' : 'active']--;
        if (!removed) counts[paused ? 'paused' : 'active']++;
      }
      return false;
    });
    return { ...page, items, counts: updatedRows === memberships.size ? counts : undefined };
  });
  if (removed) {
    for (const { id } of reviewers) {
      client.removeQueries({ queryKey: libraryKeys.detail(username, id), type: 'inactive' });
      client.removeQueries({ queryKey: libraryKeys.cardPages(username, id), type: 'inactive' });
    }
  }
  client.removeQueries({ queryKey: reviewKeys.of(username), type: 'inactive' });
}
