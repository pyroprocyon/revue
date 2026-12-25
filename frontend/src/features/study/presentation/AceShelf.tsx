import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { reachedOn, type Aces } from '../application/aces';
import { AceCard } from './AceCard';
import { aceCountText, reachedOnText, ROYALS, royalText, type Royal } from './acePresentation';
import { CountingRoyalCard } from './RoyalCard';
import { useAceHand } from './useAceHand';

type AceShelfProps = Readonly<{ aces: Aces; nameplate: string | null; withQueen: boolean }>;

/** `name` takes the place of the shelf's own words while the card is in front. */
type ShelfCard = Readonly<{ key: string; card: ReactNode; text: string; name?: string }>;

/**
 * The milestones as a hand of cards on a shelf, with the Queen after them and the King last. He joins once she comes.
 * Each is the card for the milestone they come at. The newest milestone starts in front. The buttons, the arrow keys
 * and a list say in words what it shows.
 */
export function AceShelf({ aces, nameplate, withQueen }: AceShelfProps) {
  const cards = shelfCards(aces, withQueen);
  const lastCard = cards.length - 1;
  const { shelfRef, front, show } = useAceHand(cards.length, firstInFront(cards, aces));
  const hasSeveral = lastCard > 0;
  return (
    <section ref={shelfRef} aria-label="Milestones" className="ace-shelf">
      <div aria-hidden="true" className="ace-hand" data-still={!hasSeveral || undefined}>
        {cards.map(({ key, card }) => (
          <Fragment key={key}>{card}</Fragment>
        ))}
      </div>
      <div className="ace-plank" data-bare={nameplate === null || undefined}>
        {hasSeveral && (
          <button
            type="button"
            aria-label="Earlier milestone"
            aria-disabled={front.index === 0}
            onClick={() => show(front.index - 1)}
          >
            <ChevronLeft aria-hidden="true" className="size-5" />
          </button>
        )}
        {nameplate !== null && <p>{cards[front.index].name ?? nameplate}</p>}
        {hasSeveral && (
          <button
            type="button"
            aria-label="Later milestone"
            aria-disabled={front.index === lastCard}
            onClick={() => show(front.index + 1)}
          >
            <ChevronRight aria-hidden="true" className="size-5" />
          </button>
        )}
      </div>
      <p aria-live="polite" className="sr-only">
        {front.moved && cards[front.index].text}
      </p>
      <ul className="sr-only">
        {cards.map(({ key, text }) => (
          <li key={key}>{text}</li>
        ))}
      </ul>
    </section>
  );
}

function shelfCards(aces: Aces, withQueen: boolean): readonly ShelfCard[] {
  const cards: ShelfCard[] = aces.milestones
    .filter((milestone) => royalAt(milestone.aces) === undefined)
    .map((milestone) => {
      const reached = reachedOnText(milestone.reachedOn, aces);
      return {
        key: String(milestone.aces),
        card: <AceCard aces={milestone.aces} note={reached} />,
        text: `${aceCountText(milestone.aces)}, ${reached}`,
      };
    });
  if (withQueen) cards.push(royalShelfCard('queen', aces));
  if (reachedOn(aces, ROYALS.queen.comesAt) !== null) cards.push(royalShelfCard('king', aces));
  return cards;
}

function royalShelfCard(who: Royal, aces: Aces): ShelfCard {
  const { name, comesAt } = ROYALS[who];
  const hasCome = reachedOn(aces, comesAt) !== null;
  return {
    key: who,
    card: <CountingRoyalCard who={who} aces={aces.count} hasCome={hasCome} />,
    text: royalText(who, aces),
    name,
  };
}

function royalAt(aces: number) {
  return (['queen', 'king'] as const).find((who) => ROYALS[who].comesAt === aces);
}

function firstInFront(cards: readonly ShelfCard[], { milestones }: Aces) {
  const newest = milestones.at(-1)!.aces;
  const inFront = royalAt(newest) ?? String(newest);
  return cards.findIndex(({ key }) => key === inFront);
}
