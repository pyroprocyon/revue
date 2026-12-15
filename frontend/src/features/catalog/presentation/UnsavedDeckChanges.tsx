import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useOutletContext } from 'react-router';
import { useWorkspaceBlocker } from '../../../shared/navigation/WorkspaceRouter';
import { holdUnsavedWork } from '../../../shared/navigation/unsavedWork';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { DraftContext, HasDraftsContext, type DiscardPrompt, type DraftGuard } from './deckDrafts';

export { useHasUnsavedDeckChanges, useReadDeckDrafts } from './deckDrafts';

export function UnsavedDeckChanges() {
  const account = useOutletContext();
  const drafts = useRef(new Set<string>());
  const [hasDrafts, setHasDrafts] = useState(false);
  const [Prompt, setPrompt] = useState<DiscardPrompt | null>(null);
  const [pendingAction, setPendingAction] = useState<(() => void) | null>(null);
  const guard = useMemo<DraftGuard>(
    () => ({
      hasDrafts: () => drafts.current.size > 0,
      register(id, prompt) {
        drafts.current.add(id);
        setHasDrafts(true);
        setPrompt(() => prompt);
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
      {showPrompt && Prompt && <Prompt key={promptKey} onStay={stay} onDiscard={discard} />}
    </DraftContext>
  );
}

export function useDeckDraftGuard() {
  const guard = useContext(DraftContext);
  if (!guard) throw new Error('Deck editors need UnsavedDeckChanges');
  return guard;
}
