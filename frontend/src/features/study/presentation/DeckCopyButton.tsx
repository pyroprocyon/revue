import { Link } from 'react-router';
import type { SharedDeck } from '../../catalog/application/sharedDeck';
import { saveDeckAfterSignIn } from '../../../shared/funnel/linkSource';
import { deckPath, pathWithReturnTo, REGISTER_PATH, setSharePath } from '../../../shared/navigation/paths';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import type { DeckCopy } from './useDeckCopy';

type DeckCopyButtonProps = Readonly<{ deck: SharedDeck; copy: DeckCopy; className: string }>;

/** The one way to keep a classmate's deck. It becomes the way to the student's own deck once there is one. */
export function DeckCopyButton({ deck, copy, className }: DeckCopyButtonProps) {
  const { ownership, saving, save } = copy;
  switch (ownership.kind) {
    case 'checking':
      return null;
    case 'guest':
      return (
        <Link
          to={pathWithReturnTo(REGISTER_PATH, setSharePath(deck.code))}
          className={className}
          onClick={() => saveDeckAfterSignIn(deck.code)}
        >
          Save a copy
        </Link>
      );
    case 'unsaved':
      return (
        <FocusKeepingButton unavailable={saving} aria-busy={saving} className={className} onClick={save}>
          {saving ? 'Saving…' : 'Save a copy'}
        </FocusKeepingButton>
      );
    default:
      return (
        <Link to={deckPath(ownership.deckId)} className={className}>
          {ownership.kind === 'own' ? 'Open deck' : 'Open in Library'}
        </Link>
      );
  }
}
