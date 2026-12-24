import './deck-metals.css';
import './exam-aces.css';
import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { textButton } from '../../../shared/ui/buttonStyles';
import { countText } from '../../../shared/ui/cardCount';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';
import { aceBadge, deckMetal, strongestFirst, type DeckAces, type ExamAces } from '../application/examAces';
import type { Exam, ExamChoice } from '../application/exams';
import { aceCountText, aceNoun, keeperCountText } from './acePresentation';
import { savedExamDayText } from './examPresentation';
import { DiamondLineHeart, HeartMark } from './RevueHeart';

const MOST_CARDS_IN_ROW = 6;
const MOST_CARDS_WITHOUT_A_SWIPE = 3;
const MOST_ACES_BESIDE_THE_WORD = 999;

type TitledDeck = DeckAces & Readonly<{ title: string }>;

/** The topic IDs that `choices` no longer has were deleted after the counts were read. */
function titledDecks(decks: readonly DeckAces[], choices: readonly ExamChoice[]): TitledDeck[] {
  const counts = new Map(decks.map((deck) => [deck.id, deck]));
  return choices.flatMap(({ id, title }) => {
    const deck = counts.get(id);
    return deck ? [{ ...deck, title }] : [];
  });
}

export function ExamAcesByDeck({
  aces: { decks: counts, dueBeforeExam },
  exam,
  choices,
  today,
}: Readonly<{ aces: ExamAces; exam: Exam; choices: readonly ExamChoice[]; today: string }>) {
  const headingId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const [showsAll, setShowsAll] = useState(false);
  const phone = useMediaQuery('(width < 40rem)');

  useLayoutEffect(() => {
    if (showsAll) heading.current?.focus();
  }, [showsAll]);

  const decks = strongestFirst(titledDecks(counts, choices));
  const keepers = decks.reduce((sum, deck) => sum + deck.keepers, 0);
  const aces = decks.reduce((sum, deck) => sum + deck.aces, 0);
  const inRow = decks.slice(0, MOST_CARDS_IN_ROW);
  const rowHasAces = inRow.some((deck) => deck.aces > 0);
  const swipes = phone && inRow.length > MOST_CARDS_WITHOUT_A_SWIPE;
  return (
    <section aria-labelledby={headingId} className="exam-aces">
      <header>
        <h3 ref={heading} id={headingId} tabIndex={-1} className="text-body font-semibold outline-none">
          Keepers by deck
        </h3>
        <p className="text-label text-muted">
          {keeperCountText(keepers)}
          {aces > 0 && ` · ${aceCountText(aces)}`}
        </p>
      </header>
      {showsAll ? (
        <ul className="deck-ace-list">
          {decks.map((deck) => (
            <DeckRow key={deck.id} deck={deck} />
          ))}
        </ul>
      ) : (
        <ul
          className="deck-ace-row"
          data-decks={inRow.length}
          tabIndex={swipes ? 0 : undefined /* NOSONAR S6845: WebKit skips unfocusable scroll panes. */}
        >
          {inRow.map((deck) => (
            <li key={deck.id}>
              <DeckCard deck={deck} reservesAceLine={rowHasAces} />
            </li>
          ))}
        </ul>
      )}
      {decks.length > MOST_CARDS_IN_ROW && (
        <div className="-mt-2 flex justify-end">
          <button
            type="button"
            className={`${textButton} -me-2`}
            aria-expanded={showsAll}
            onClick={() => setShowsAll(!showsAll)}
          >
            {showsAll ? 'Show fewer' : `See all ${decks.length} decks`}
          </button>
        </div>
      )}
      <p className="text-label text-pretty text-muted">
        Revue can wait a week or more to ask a Keeper again, and a month or more for an Ace.
        {dueBeforeExam && exam.daysLeft > 0 && (
          <>
            {' '}
            {keepers === 1 ? 'Your Keeper still needs' : 'Some Keepers still need'} a review before{' '}
            <span className="whitespace-nowrap">
              {exam.daysLeft === 1 ? 'tomorrow' : savedExamDayText(exam.date, today)}
            </span>
            .
          </>
        )}
      </p>
    </section>
  );
}

function DeckCard({ deck, reservesAceLine }: Readonly<{ deck: TitledDeck; reservesAceLine: boolean }>) {
  const { title, keepers, aces, cards } = deck;
  if (keepers === 0)
    return (
      <div className="deck-ace-card">
        <strong>{title}</strong>
        <p>No Keepers yet</p>
      </div>
    );
  const metal = deckMetal(deck);
  const isFull = metal === 'black-steel';
  return (
    <div className="deck-plate deck-ace-card" data-metal={metal}>
      {!isFull && <HeartMark className="deck-plate-mark" />}
      <strong>{title}</strong>
      {isFull && (
        <span className="deck-ace-seal">
          <DiamondLineHeart />
        </span>
      )}
      <p>
        <b>{countText(keepers)}</b> <span>of {countText(cards)}</span>
      </p>
      <ShareBar deck={deck} />
      {reservesAceLine && <span className="deck-ace-line">{aces > 0 && <AceTag deck={deck} />}</span>}
    </div>
  );
}

function DeckRow({ deck }: Readonly<{ deck: TitledDeck }>) {
  const { title, keepers, aces, cards } = deck;
  return (
    <li>
      {keepers === 0 ? (
        <span className="deck-ace-mini" />
      ) : (
        <span className="deck-plate deck-ace-mini" data-metal={deckMetal(deck)}>
          <HeartMark className="deck-plate-mark" />
        </span>
      )}
      <span className="font-medium wrap-anywhere">{title}</span>
      <span className="deck-ace-counts text-label text-muted">
        {keepers === 0 ? (
          'No Keepers yet'
        ) : (
          <>
            <span>
              <b className="text-body font-bold text-ink">{countText(keepers)}</b> of {countText(cards)}
            </span>
            {aces > 0 && <AceTag deck={deck} />}
          </>
        )}
      </span>
      <ShareBar deck={deck} />
    </li>
  );
}

function AceTag({ deck }: Readonly<{ deck: DeckAces }>) {
  const hidesWord = deck.aces > MOST_ACES_BESIDE_THE_WORD;
  return (
    <span className="ace-tag" data-badge={aceBadge(deck)}>
      <b>{countText(deck.aces)}</b> <span className={hidesWord ? 'sr-only' : undefined}>{aceNoun(deck.aces)}</span>
    </span>
  );
}

function ShareBar({ deck: { keepers, cards } }: Readonly<{ deck: DeckAces }>) {
  return <span className="deck-bar" style={{ '--deck-share': `${(100 * keepers) / cards}%` } as CSSProperties} />;
}
