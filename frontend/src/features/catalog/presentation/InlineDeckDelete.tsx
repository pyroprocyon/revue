import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { Trash2 } from 'lucide-react';
import { useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import type { Deck, DeckActionTarget } from '../application/decks';
import { destructiveChoiceButton, keepChoiceButton } from '../../../shared/ui/buttonStyles';
import { DeckUndoWindow } from './DeckUndoWindow';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { SettingDangerRow, SettingGroup } from '../../../shared/ui/SettingSwitch';

type Props = {
  deck: Deck;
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

  // A failed delete adds its error above the buttons, which can push them out of the side pane.
  useLayoutEffect(() => {
    if (!deleting) keep.current?.parentElement?.scrollIntoView?.({ block: 'nearest' });
  }, [deleting]);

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
    <SettingGroup>
      <section aria-labelledby={titleId} className="scroll-mb-8">
        {target ? (
          <>
            <InlineConfirmationHeading
              titleId={titleId}
              title="Delete deck?"
              descriptionClassName="mt-1 text-label wrap-anywhere"
            >
              This removes the deck, its cards, and study progress.
            </InlineConfirmationHeading>
            <DeckUndoWindow id={warningId} />
            <form
              className="mt-3"
              aria-busy={deleting}
              onSubmit={(event) => {
                event.preventDefault();
                if (!deleting && !deleteBlocked) onDelete(target);
              }}
            >
              <div className="mb-3 empty:hidden">{problem}</div>
              <InlineConfirmationActions className="scroll-mb-8" endAligned>
                <FocusKeepingButton
                  ref={keep}
                  aria-describedby={warningId}
                  className={keepChoiceButton}
                  unavailable={deleting}
                  onClick={cancel}
                  onKeyDown={cancelOnEscape}
                >
                  Keep
                </FocusKeepingButton>
                <FocusKeepingButton
                  type="submit"
                  aria-describedby={warningId}
                  className={destructiveChoiceButton}
                  unavailable={deleting || deleteBlocked}
                >
                  <Trash2 aria-hidden="true" className="size-5 shrink-0" />
                  {deleting ? 'Deleting…' : 'Delete'}
                </FocusKeepingButton>
              </InlineConfirmationActions>
            </form>
          </>
        ) : (
          <SettingDangerRow
            ref={trigger}
            titleId={titleId}
            label="Delete deck"
            hint="You can restore it from Recently deleted for 24 hours."
            onClick={() => {
              onOpen();
              const { id, title, archived } = deck;
              setTarget({ id, title, archived });
            }}
          />
        )}
      </section>
    </SettingGroup>
  );
}
