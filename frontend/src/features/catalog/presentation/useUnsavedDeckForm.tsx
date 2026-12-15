import { useCallback, useEffect, useId, useRef } from 'react';
import { destructiveGlassOutlineButton, indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { DeckActionModal } from './DeckActionModal';
import type { DiscardPrompt } from './deckDrafts';
import { useDeckDraftGuard } from './UnsavedDeckChanges';

export function useUnsavedDeckForm(dirty: boolean) {
  const guard = useDeckDraftGuard();
  const id = useId();
  const unregister = useRef<(() => void) | undefined>(undefined);
  const forgetDraft = useCallback(() => {
    unregister.current?.();
    unregister.current = undefined;
  }, []);
  useEffect(() => {
    if (dirty) unregister.current = guard.register(id, DiscardDialog);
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

const DiscardDialog: DiscardPrompt = function DiscardDialog({ onStay, onDiscard }) {
  const headingId = useId();
  const descriptionId = useId();
  return (
    <DeckActionModal
      headingId={headingId}
      descriptionId={descriptionId}
      view="confirm"
      discardPrompt
      onBack={onStay}
      onCloseGesture={onStay}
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
        <button type="button" data-deck-dialog-focus="" className={`${indigoGlassButton} text-label!`} onClick={onStay}>
          Keep editing
        </button>
      </div>
    </DeckActionModal>
  );
};
