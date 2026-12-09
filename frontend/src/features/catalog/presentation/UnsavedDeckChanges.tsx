import { NativeDialog } from '../../../shared/ui/NativeDialog';
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from 'react';
import { Outlet, useOutletContext } from 'react-router';
import { destructiveGlassOutlineButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { useWorkspaceBlocker } from '../../../shared/navigation/WorkspaceRouter';
import { holdUnsavedWork } from '../../../shared/navigation/unsavedWork';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';

type DraftGuard = {
  hasDrafts: () => boolean;
  register: (id: string) => () => void;
  confirm: (action: () => void) => void;
  clear: () => void;
};
const DraftContext = createContext<DraftGuard | null>(null);
const HasDraftsContext = createContext(false);

export function UnsavedDeckChanges() {
  const account = useOutletContext();
  const drafts = useRef(new Set<string>());
  const [hasDrafts, setHasDrafts] = useState(false);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const guard = useMemo<DraftGuard>(
    () => ({
      hasDrafts: () => drafts.current.size > 0,
      register(id) {
        drafts.current.add(id);
        setHasDrafts(true);
        return () => {
          drafts.current.delete(id);
          setHasDrafts(drafts.current.size > 0);
        };
      },
      confirm(action) {
        setPendingAction(() => action);
      },
      clear() {
        drafts.current.clear();
        setHasDrafts(false);
      },
    }),
    [],
  );
  const blocker = useWorkspaceBlocker(hasDrafts, guard.hasDrafts);
  const interactionsPaused = useContext(InteractionPausedContext);
  // A modal dialog escapes its ancestors' inert state, so the prompt waits until the session check ends.
  const showPrompt = (pendingAction !== null || blocker.pending !== null) && !interactionsPaused;
  // Back can block again immediately after Keep editing closes the dialog. Mount a fresh prompt for that entry.
  const promptKey = blocker.pending?.location.key ?? 'confirm';

  useEffect(() => {
    const unsaved = () => drafts.current.size > 0;
    function warnOnUnload(event: BeforeUnloadEvent) {
      if (unsaved()) event.preventDefault();
    }
    window.addEventListener('beforeunload', warnOnUnload);
    const releaseUnsavedWork = holdUnsavedWork(unsaved);
    return () => {
      window.removeEventListener('beforeunload', warnOnUnload);
      releaseUnsavedWork();
    };
  }, []);

  function stay() {
    setPendingAction(null);
    if (blocker.pending !== null) blocker.reset();
  }
  function discard() {
    setPendingAction(null);
    if (pendingAction) pendingAction();
    else if (blocker.pending !== null) blocker.proceed();
  }

  return (
    <DraftContext value={guard}>
      <HasDraftsContext value={hasDrafts}>
        <Outlet context={account} />
      </HasDraftsContext>
      {showPrompt && <DiscardDialog key={promptKey} onStay={stay} onDiscard={discard} />}
    </DraftContext>
  );
}

export function useDeckDraftGuard() {
  const guard = useContext(DraftContext);
  if (!guard) throw new Error('Deck editors need UnsavedDeckChanges');
  return guard;
}

export function useReadDeckDrafts() {
  return useContext(DraftContext)?.hasDrafts;
}

export function useHasUnsavedDeckChanges() {
  return useContext(HasDraftsContext);
}

export function useUnsavedDeckForm(dirty: boolean) {
  const guard = useDeckDraftGuard();
  const id = useId();
  const unregister = useRef<(() => void) | undefined>(undefined);
  const forgetDraft = useCallback(() => {
    unregister.current?.();
    unregister.current = undefined;
  }, []);
  useEffect(() => {
    if (dirty) unregister.current = guard.register(id);
    return forgetDraft;
  }, [dirty, guard, id, forgetDraft]);
  function cancel(action: () => void) {
    if (!unregister.current) {
      action();
      return;
    }
    guard.confirm(() => {
      forgetDraft();
      action();
    });
  }
  return { saved: forgetDraft, cancel };
}

function DiscardDialog({ onStay, onDiscard }: Readonly<{ onStay: () => void; onDiscard: () => void }>) {
  const dialog = useRef<HTMLDialogElement>(null);
  const keepEditing = useRef<HTMLButtonElement>(null);
  const headingId = useId();
  const descriptionId = useId();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    keepEditing.current?.focus();
    return () => element?.close();
  }, []);
  function stay() {
    dialog.current?.close();
    onStay();
  }
  return (
    <NativeDialog
      ref={dialog}
      aria-labelledby={headingId}
      aria-describedby={descriptionId}
      onDismiss={stay}
      className="dialog-frame"
    >
      <h2 id={headingId} className="text-section font-bold">
        Discard your changes?
      </h2>
      <p id={descriptionId} className="mt-2 text-body text-muted">
        Your unsaved text will be lost.
      </p>
      <div className="dialog-frame-footer grid gap-3 sm:grid-cols-2">
        <button type="button" className={destructiveGlassOutlineButton} onClick={onDiscard}>
          Discard changes
        </button>
        <button ref={keepEditing} type="button" className={indigoGlassButton} onClick={stay}>
          Keep editing
        </button>
      </div>
    </NativeDialog>
  );
}
