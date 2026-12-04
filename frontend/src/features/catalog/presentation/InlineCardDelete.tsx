import { Trash2 } from 'lucide-react';
import { useContext, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import { destructiveGlassOutlineButton, neutralGlassOutlineButton } from '../../../shared/ui/buttonStyles';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { DeckWriteProblem } from './DeckWriteProblem';
import type { DeckWriteState } from './useDecks';

type Props = {
  questionId: string;
  contentVersion: number;
  compact?: boolean;
  writeState: DeckWriteState;
  onOpen: () => void;
  onDelete: (confirmation: HTMLFormElement, contentVersion: number, closeConfirmation: () => void) => void;
};

const scrollMargin = 'scroll-mb-[max(1rem,env(safe-area-inset-bottom))]';
const confirmationButton = `${scrollMargin} min-w-0 aria-disabled:cursor-wait aria-disabled:opacity-60 max-sm:px-2.5`;

export function InlineCardDelete({
  questionId,
  contentVersion,
  compact,
  writeState,
  onOpen,
  onDelete,
}: Readonly<Props>) {
  const [confirmedVersion, setConfirmedVersion] = useState<number | null>(null);
  const confirming = confirmedVersion !== null;
  const trigger = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const titleId = useId();
  const consequenceId = useId();
  const interactionsPaused = useContext(InteractionPausedContext);
  const deleting = writeState.status === 'saving';
  const deleteBlocked =
    deleting || (writeState.status === 'failed' && ['stale-card', 'not-found', 'outdated'].includes(writeState.reason));

  useEffect(() => {
    if (interactionsPaused) return;
    if (confirming) {
      keep.current?.focus({ preventScroll: true });
      keep.current?.closest('section')?.scrollIntoView?.({ block: 'nearest' });
      keep.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (returnFocus.current) {
      trigger.current?.focus();
      returnFocus.current = false;
    }
  }, [confirming, interactionsPaused]);

  function closeConfirmation() {
    returnFocus.current = true;
    setConfirmedVersion(null);
  }

  function cancel() {
    if (!deleting) closeConfirmation();
  }

  function cancelOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    cancel();
  }

  if (writeState.status === 'failed' && writeState.reason === 'signed-out') return null;

  if (!confirming) {
    return (
      <button
        ref={trigger}
        type="button"
        aria-describedby={questionId}
        className={`${destructiveGlassOutlineButton} ${compact ? '' : 'w-full'} disabled:cursor-wait disabled:opacity-60`}
        disabled={deleting}
        onClick={() => {
          onOpen();
          setConfirmedVersion(contentVersion);
        }}
      >
        <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
        Delete
      </button>
    );
  }

  return (
    <section
      className={`${scrollMargin} min-w-0 basis-full`}
      aria-labelledby={titleId}
      aria-describedby={questionId}
      hidden={interactionsPaused}
    >
      <InlineConfirmationHeading titleId={titleId} descriptionId={consequenceId} title="Delete card?">
        You can restore this card and its review progress from Recently deleted for 24 hours.
      </InlineConfirmationHeading>
      <form
        className="mt-3"
        aria-busy={deleting}
        onSubmit={(event) => {
          event.preventDefault();
          if (!deleteBlocked) onDelete(event.currentTarget, confirmedVersion, closeConfirmation);
        }}
      >
        <DeckWriteProblem state={writeState} deletingCard />
        <InlineConfirmationActions equalWidth>
          <button
            ref={keep}
            type="button"
            aria-describedby={consequenceId}
            aria-disabled={deleting}
            className={`${neutralGlassOutlineButton} ${confirmationButton}`}
            onClick={cancel}
            onKeyDown={cancelOnEscape}
          >
            Keep card
          </button>
          <button
            type="submit"
            aria-describedby={consequenceId}
            aria-disabled={deleteBlocked}
            className={`${destructiveGlassOutlineButton} ${confirmationButton}`}
            onKeyDown={cancelOnEscape}
          >
            <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
            {deleting ? 'Deleting…' : 'Delete card'}
          </button>
        </InlineConfirmationActions>
      </form>
    </section>
  );
}
