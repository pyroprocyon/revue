import { Share2 } from 'lucide-react';
import { useState } from 'react';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { glassIconButton, indigoGlassOutlineButton } from '../../../shared/ui/buttonStyles';
import { DeckActionLoading } from '../../../shared/ui/DeckActionModal';
import { IconButton } from '../../../shared/ui/IconButton';
import type { ShareDeckDialogProps } from './ShareDeckDialog';

const { usePageModule: useShareDeckDialog } = pageModule(
  () => import('./ShareDeckDialog').then(({ ShareDeckDialog }) => ShareDeckDialog),
  { retryOnError: true },
);

type ShareDeckOptions = Omit<ShareDeckDialogProps, 'onClose'> &
  Readonly<{
    available: boolean;
    wide: boolean;
    onOpen: () => void;
    onClose: (trigger: HTMLElement | null) => void;
  }>;

export function useShareDeck({ available, wide, onOpen, onClose, onTurnedOff, ...deck }: ShareDeckOptions) {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);

  function open(opener: HTMLElement) {
    onOpen();
    setTrigger(opener);
  }
  function close() {
    setTrigger(null);
    onClose(trigger);
  }

  const button = available && <ShareDeckButton wide={wide} onOpen={open} />;
  const dialog = trigger && available && (
    <DeferredShareDeck
      {...deck}
      onClose={close}
      onTurnedOff={() => {
        close();
        onTurnedOff();
      }}
    />
  );
  return { button, dialog, reset: () => setTrigger(null) };
}

function ShareDeckButton({ wide, onOpen }: Readonly<{ wide: boolean; onOpen: (opener: HTMLElement) => void }>) {
  const shared = {
    'aria-haspopup': 'dialog',
    onClick: (event: { currentTarget: HTMLElement }) => onOpen(event.currentTarget),
  } as const;
  const icon = <Share2 aria-hidden="true" className="size-5 shrink-0" />;
  if (!wide) {
    return (
      <IconButton label="Share deck" className={`${glassIconButton} share-deck-button`} {...shared}>
        {icon}
      </IconButton>
    );
  }
  return (
    <button
      type="button"
      aria-label="Share deck"
      className={`${indigoGlassOutlineButton} share-deck-button shrink-0`}
      {...shared}
    >
      {icon}
      Share
    </button>
  );
}

function DeferredShareDeck(props: ShareDeckDialogProps) {
  const dialog = useShareDeckDialog();
  if (dialog && 'component' in dialog) return <dialog.component {...props} />;
  return <ShareDeckLoading failed={dialog ? 'error' in dialog : false} onClose={props.onClose} />;
}

export function ShareDeckLoading({ failed, onClose }: Readonly<{ failed: boolean; onClose: () => void }>) {
  return (
    <DeckActionLoading
      title="Send to your class"
      message={failed ? 'The link couldn’t load.' : 'Loading the link…'}
      help={failed ? 'Close and reopen to try again.' : undefined}
      onClose={onClose}
    />
  );
}
