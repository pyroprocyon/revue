import { Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { DeckActionTarget } from '../application/decks';
import {
  destructiveGlassOutlineButton,
  inlineConfirmationButton,
  neutralGlassOutlineButton,
} from '../../../shared/ui/buttonStyles';
import { DeckUndoWindow } from './DeckUndoWindow';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { dividedSettingSection } from '../../../shared/ui/SettingLabel';

type Props = {
  deck: DeckActionTarget;
  deleting: boolean;
  deleteBlocked: boolean;
  problem: ReactNode;
  onOpen: () => void;
  onDelete: (target: DeckActionTarget) => void;
};

export function InlineDeckDelete({ deck, deleting, deleteBlocked, problem, onOpen, onDelete }: Readonly<Props>) {
  const [target, setTarget] = useState<DeckActionTarget | null>(null);
  const confirming = target !== null;
  const trigger = useRef<HTMLButtonElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);
  const titleId = useId();
  const warningId = useId();

  useLayoutEffect(() => {
    if (confirming) {
      keep.current?.focus({ preventScroll: true });
      keep.current?.closest('section')?.scrollIntoView?.({ block: 'nearest' });
    } else if (returnFocus.current) {
      trigger.current?.focus();
      returnFocus.current = false;
    }
  }, [confirming]);

  function cancel() {
    returnFocus.current = true;
    setTarget(null);
  }

  function cancelOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!deleting) cancel();
  }

  return (
    <section className={dividedSettingSection} aria-labelledby={titleId}>
      <InlineConfirmationHeading
        titleId={titleId}
        title={confirming ? 'Delete deck?' : 'Delete deck'}
        descriptionClassName="mt-1 text-support wrap-anywhere"
      >
        {target
          ? `This removes “${target.title}”, its cards, and review history.`
          : 'Removes the cards and their review progress.'}
      </InlineConfirmationHeading>
      {confirming ? (
        <DeckUndoWindow id={warningId} />
      ) : (
        <p id={warningId} className="mt-2 text-support text-muted">
          You can undo this for one minute.
        </p>
      )}
      {target ? (
        <form
          className="mt-3"
          aria-busy={deleting}
          onSubmit={(event) => {
            event.preventDefault();
            if (!deleting && !deleteBlocked) onDelete(target);
          }}
        >
          {problem}
          <InlineConfirmationActions>
            <button
              ref={keep}
              type="button"
              aria-describedby={warningId}
              className={`${neutralGlassOutlineButton} ${inlineConfirmationButton}`}
              disabled={deleting}
              onClick={cancel}
              onKeyDown={cancelOnEscape}
            >
              Keep
            </button>
            <button
              type="submit"
              aria-describedby={warningId}
              className={`${destructiveGlassOutlineButton} ${inlineConfirmationButton}`}
              disabled={deleting || deleteBlocked}
            >
              <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
              {deleting ? 'Deleting…' : 'Delete'}
            </button>
          </InlineConfirmationActions>
        </form>
      ) : (
        <button
          ref={trigger}
          type="button"
          aria-describedby={warningId}
          className={`${destructiveGlassOutlineButton} mt-3 w-full`}
          onClick={() => {
            onOpen();
            const { id, title, archived } = deck;
            setTarget({ id, title, archived });
          }}
        >
          <Trash2 aria-hidden="true" className="size-[1.125em] shrink-0" />
          Delete
        </button>
      )}
    </section>
  );
}
