import './share-button.css';
import { Share2 } from 'lucide-react';
import { useState } from 'react';
import { pageModule } from '../../../shared/navigation/usePageModule';
import { glassIconButton, indigoGlassOutlineButton } from '../../../shared/ui/buttonStyles';
import { DeckActionLoading } from '../../../shared/ui/DeckActionModal';
import { IconButton } from '../../../shared/ui/IconButton';
import type { LinkSign } from '../application/sharedDeck';
import type { ShareDeckDialogProps } from './ShareDeckDialog';

const { usePageModule: useShareDeckDialog } = pageModule(
  () => import('./ShareDeckDialog').then(({ ShareDeckDialog }) => ShareDeckDialog),
  { retryOnError: true },
);

type ShareDeckOptions = Omit<ShareDeckDialogProps, 'onClose'> &
  Readonly<{
    available: boolean;
    linkSign: LinkSign;
    wide: boolean;
    onOpen: () => void;
    onClose: (trigger: HTMLElement | null) => void;
  }>;

export function useShareDeck({ available, linkSign, wide, onOpen, onClose, onTurnedOff, ...deck }: ShareDeckOptions) {
  const [trigger, setTrigger] = useState<HTMLElement | null>(null);

  function open(opener: HTMLElement) {
    onOpen();
    setTrigger(opener);
  }
  function close(returnFocusTo = trigger) {
    setTrigger(null);
    onClose(returnFocusTo);
  }

  // A deck that lost its last card can still have its link on, and only this button turns it off.
  const hasCards = deck.deck.cardCount > 0;
  const hasShareButton = available && (hasCards || linkSign !== null);
  const button = hasShareButton && <ShareDeckButton linkSign={linkSign} wide={wide} onOpen={open} />;
  const dialog = trigger && available && (
    <DeferredShareDeck
      {...deck}
      onClose={() => close()}
      onTurnedOff={() => {
        // Without cards, the button leaves once the link is off, and focus on it would be lost.
        close(hasCards ? trigger : null);
        onTurnedOff();
      }}
    />
  );
  return { button, dialog, reset: () => setTrigger(null) };
}

type ShareDeckButtonProps = Readonly<{
  linkSign: LinkSign;
  wide: boolean;
  onOpen: (opener: HTMLElement) => void;
}>;

const SIGN_TEXT = { ON: 'Share deck. The link is on.', NEWS: 'Share deck. There is news about the link.' };

function ShareDeckButton({ linkSign, wide, onOpen }: ShareDeckButtonProps) {
  const label = linkSign ? SIGN_TEXT[linkSign] : 'Share deck';
  const dot = linkSign && <span aria-hidden="true" className="link-dot" data-news={linkSign === 'NEWS' || undefined} />;
  const shared = {
    'data-link-sign': linkSign ?? undefined,
    'aria-haspopup': 'dialog',
    onClick: (event: { currentTarget: HTMLElement }) => onOpen(event.currentTarget),
  } as const;
  if (!wide) {
    return (
      <IconButton label={label} className={`${glassIconButton} share-deck-button`} {...shared}>
        {/* Two of its three dots are on the right, so the middle of its box looks off-center in a circle. */}
        <Share2 aria-hidden="true" className="size-5 shrink-0 -translate-x-[6%]" />
        {dot}
      </IconButton>
    );
  }
  return (
    <button
      type="button"
      aria-label={label}
      className={`${indigoGlassOutlineButton} share-deck-button shrink-0`}
      {...shared}
    >
      <Share2 aria-hidden="true" className="size-5 shrink-0" />
      Share
      {dot}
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
