import { Link } from 'react-router';
import type { SharedDeck } from '../../catalog/application/sharedDeck';
import { saveDeckAfterSignIn } from '../../../shared/funnel/linkSource';
import { setSharePath, signInPath } from '../../../shared/navigation/paths';
import { indigoGlassButton, secondaryButton } from '../../../shared/ui/buttonStyles';
import { cardNoun, countText } from '../../../shared/ui/cardCount';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { dateFormat } from './dateFormat';
import { DeckCopyButton } from './DeckCopyButton';
import type { DeckCopy } from './useDeckCopy';

/** The daily new cards of an account that never changed them. */
const NEW_CARDS_A_DAY = 10;
const shortDayText = dateFormat({ month: 'short', day: 'numeric' });

type KeepDeckOfferProps = Readonly<{ deck: SharedDeck; copy: DeckCopy; signupPaused: boolean }>;

export function KeepDeckOffer({ deck, copy, signupPaused }: KeepDeckOfferProps) {
  const needsSignIn = copy.ownership.kind === 'guest' && signupPaused;
  const { heading, text } = needsSignIn ? PAUSED_WORDS : offerWords(deck, copy);
  return (
    <section className="grid gap-3 border-t border-line px-compact-gutter py-4 sm:grid-cols-[minmax(0,1fr)_fit-content(18rem)] sm:items-center sm:gap-6 sm:px-6 sm:py-5">
      <div className="min-w-0">
        <h2 className="text-section font-bold tracking-tight text-balance">{heading}</h2>
        <p className="mt-1 text-body text-pretty text-muted">{text}</p>
      </div>
      {needsSignIn ? (
        <Link
          to={signInPath(setSharePath(deck.code))}
          className={secondaryButton}
          onClick={() => saveDeckAfterSignIn(deck.code)}
        >
          Sign in
        </Link>
      ) : (
        <DeckCopyButton deck={deck} copy={copy} className={indigoGlassButton} />
      )}
      {copy.problem && <ProblemMessage className="sm:col-span-full">{copy.problem}</ProblemMessage>}
    </section>
  );
}

const PAUSED_WORDS = {
  heading: 'New accounts are paused for now',
  text: 'Revue is full for the moment. This link and its 5 cards keep working. Already have an account? Sign in to save a copy.',
};

function offerWords(deck: SharedDeck, { ownership }: DeckCopy) {
  if (ownership.kind === 'own') {
    return { heading: 'This is your deck', text: 'Your classmates see these five cards first.' };
  }
  if (ownership.kind === 'copied') {
    return {
      heading: 'You can keep reviewing',
      text: 'This deck is in your Library. Each card comes back when it’s due.',
    };
  }
  const place = ownership.kind === 'unsaved' ? 'to your Library' : 'with a free account';
  return {
    heading: restOfDeck(deck),
    text: `Save a copy ${place}. Each card comes back when it’s due.`,
  };
}

/** Names the test date only when the rest of the deck can start before it. */
function restOfDeck({ cardCount, cards, nextTest }: SharedDeck) {
  const more = cardCount - cards.length;
  if (more <= 0) return 'Keep reviewing these cards';
  const rest = `${countText(more)} more ${cardNoun(more)}`;
  if (nextTest && more <= nextTest.daysLeft * NEW_CARDS_A_DAY) return `${rest} before ${shortDayText(nextTest.date)}`;
  return `${rest} in this deck`;
}
