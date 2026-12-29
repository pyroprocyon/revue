import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Fragment, type ReactNode } from 'react';
import { isFirstAceNew, reachedOn, type Aces } from '../application/aces';
import { AceCard } from './AceCard';
import { aceCountText, reachedOnText, ROYAL_VISITS, royalText, type RoyalVisit } from './acePresentation';
import { FirstAceLight } from './FirstAceLight';
import { MOON } from './MoonLook';
import { CountingRoyalCard } from './RoyalCard';
import { ShelfSky } from './ShelfSky';
import { SUN } from './SunLook';
import { useAceHand } from './useAceHand';

const LOOKS = { moon: MOON, sun: SUN };

type AceShelfProps = Readonly<{ aces: Aces; nameplate: string | null; withQueen: boolean }>;

/** `name` takes the place of the shelf's own words while the card is in front. */
type ShelfCard = Readonly<{ key: string; card: ReactNode; text: string; name?: string }>;

/**
 * The milestones as a hand of cards on a shelf, with the Queens and Kings after them. Each of them waits in the dark
 * once the one before has come, and is the card for the milestone they come at. The newest milestone starts in front.
 * The buttons, the arrow keys and a list say in words what it shows.
 */
export function AceShelf({ aces, nameplate, withQueen }: AceShelfProps) {
  const cards = shelfCards(aces, withQueen);
  const isFirstAce = isFirstAceNew(aces);
  const lastCard = cards.length - 1;
  const { shelfRef, front, show } = useAceHand(cards.length, firstInFront(cards, aces));
  const hasSeveral = lastCard > 0;
  return (
    <section ref={shelfRef} aria-label="Milestones" className="ace-shelf" data-first-ace={isFirstAce || undefined}>
      <ShelfSky />
      {isFirstAce && <FirstAceLight />}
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
  const cards: readonly ShelfCard[] = aces.milestones
    .filter((milestone) => royalAt(milestone.aces) === undefined)
    .map((milestone) => {
      const reached = reachedOnText(milestone.reachedOn, aces);
      return {
        key: String(milestone.aces),
        card: <AceCard aces={milestone.aces} note={reached} />,
        text: `${aceCountText(milestone.aces)}, ${reached}`,
      };
    });
  if (!withQueen) return cards;
  const next = ROYAL_VISITS.findIndex(({ comesAt }) => reachedOn(aces, comesAt) === null);
  const shown = next < 0 ? ROYAL_VISITS : ROYAL_VISITS.slice(0, next + 1);
  return [...cards, ...shown.map((visit) => royalShelfCard(visit, aces))];
}

function royalShelfCard(visit: RoyalVisit, aces: Aces): ShelfCard {
  const { key, who, look, name, comesAt } = visit;
  const hasCome = reachedOn(aces, comesAt) !== null;
  return {
    key,
    card: (
      <CountingRoyalCard who={who} look={look && LOOKS[look]} comesAt={comesAt} aces={aces.count} hasCome={hasCome} />
    ),
    text: royalText(visit, aces),
    name,
  };
}

function royalAt(aces: number) {
  return ROYAL_VISITS.find(({ comesAt }) => comesAt === aces);
}

function firstInFront(cards: readonly ShelfCard[], { milestones }: Aces) {
  const newest = milestones.at(-1)!.aces;
  const inFront = royalAt(newest)?.key ?? String(newest);
  return cards.findIndex(({ key }) => key === inFront);
}
