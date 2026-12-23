import { Ellipsis, SlidersHorizontal, SquareCheckBig, Target } from 'lucide-react';
import { useId, useRef, useState, type Ref } from 'react';
import { IconButton } from '../../../shared/ui/IconButton';
import { assignRef } from '../../../shared/ui/assignRef';
import { ActionGroup, ActionRow } from './ActionRows';
import { cardToolButton } from './CardListTools';
import { DeckActionMenuHeading, DeckActionModal } from '../../../shared/ui/DeckActionModal';

export type DeckSettingsControl = { id: string; open: boolean; onToggle: () => void; label?: string };

export function DeckMoreMenu({
  title,
  detail,
  onFocusPractice,
  onSelectCards,
  onOpenSettings,
  settingsButton,
}: Readonly<{
  title: string;
  detail: string;
  onFocusPractice?: (trigger: HTMLButtonElement) => void;
  onSelectCards?: (trigger: HTMLButtonElement) => void;
  onOpenSettings: () => void;
  settingsButton?: Ref<HTMLButtonElement>;
}>) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const headingId = useId();

  function close() {
    setOpen(false);
    requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
  }

  function closeThen(action: (trigger: HTMLButtonElement) => void) {
    setOpen(false);
    if (trigger.current) action(trigger.current);
  }

  return (
    <>
      <IconButton
        ref={(button) => {
          trigger.current = button;
          assignRef(settingsButton, button);
        }}
        label="More actions"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
        className={`${cardToolButton} relative`}
      >
        <Ellipsis aria-hidden="true" className="size-5" />
      </IconButton>
      {open && (
        <DeckActionModal headingId={headingId} view="menu" onBack={close} onCloseGesture={close}>
          <DeckActionMenuHeading
            headingId={headingId}
            title={title}
            detail={detail}
            closeLabel="Close more actions"
            onClose={close}
          />
          <div className="dialog-scroll">
            <ActionGroup>
              {onFocusPractice && (
                <ActionRow
                  icon={Target}
                  label="Focus practice"
                  hint="Practice only. Your schedule won’t change."
                  opensDialog
                  onClick={() => closeThen(onFocusPractice)}
                />
              )}
              {onSelectCards && (
                <ActionRow
                  icon={SquareCheckBig}
                  label="Select cards"
                  hint="Delete several at once"
                  opensDialog
                  onClick={() => closeThen(onSelectCards)}
                />
              )}
              <ActionRow
                icon={SlidersHorizontal}
                label="Deck settings"
                hint="Name, reviews and delete"
                opensDialog
                onClick={() => closeThen(onOpenSettings)}
              />
            </ActionGroup>
          </div>
        </DeckActionModal>
      )}
    </>
  );
}
