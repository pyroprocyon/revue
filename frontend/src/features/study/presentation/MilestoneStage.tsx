import './ace-finishes.css';
import './deck-metals.css';
import './milestone-colors.css';
import './milestone-stage.css';
import type { CSSProperties, ReactNode } from 'react';
import { countText } from '../../../shared/ui/cardCount';
import { aceFinish } from '../application/aces';
import type { DeckMetal } from '../application/examAces';
import type { AceMilestoneReached, DeckMetalReached, Milestone } from '../application/reachedToday';
import { aceNoun, shortAceCount } from './acePresentation';
import { CardBack } from './CardBack';
import { dateFormat } from '../../../shared/product/dateFormat';
import { DayCard } from './DayCard';
import { starShape } from './foilShapes';
import { GemHeart } from './GemHeart';
import { DiamondLineHeart, HeartMark } from './RevueHeart';

const MOST_CARDS_BEHIND = 2;
const reachedOnDate = dateFormat({ month: 'short', day: 'numeric' });

/** Around the front card, whose middle is at 0, 0. The left ones show only where no card and no words are. */
const STARS_RIGHT = [
  { x: 80, y: -74, radius: 10 },
  { x: 112, y: -84, radius: 5 },
  { x: 138, y: -62, radius: 6 },
];
const STARS_LEFT = [
  { x: -80, y: -44, radius: 10 },
  { x: -94, y: 10, radius: 6 },
];

type Light = 'glow' | 'faint-rays' | 'rays-and-stars';

/** The milestone's card turns over in front of the cards that came before it. The day's card stands beside it. */
export function MilestoneStage({ milestone, day }: Readonly<{ milestone: Milestone; day: number }>) {
  const { name, light, front, behind } = milestone.kind === 'aces' ? aceHand(milestone) : deckHand(milestone);
  return (
    <div
      className="day-card-stage milestone-stage"
      aria-hidden="true"
      data-milestone={name}
      data-light={light}
      data-behind={behind.length}
    >
      <div className="milestone-hand">
        <span className="milestone-glow" />
        {light !== 'glow' && <span className="milestone-rays" />}
        {light === 'rays-and-stars' && <Stars hasRoomLeft={behind.length === 0} />}
        {behind.map((card, index) => (
          <div
            key={card.key}
            className="milestone-behind"
            style={{ '--steps-back': behind.length - index } as CSSProperties}
          >
            {card.art}
          </div>
        ))}
        <div className="milestone-front">{front}</div>
        <div className="finish-card face-down-card milestone-old-side">
          <CardBack />
        </div>
      </div>
      <div className="milestone-day">
        <DayCard day={day} />
      </div>
    </div>
  );
}

type Hand = Readonly<{
  name: string;
  light: Light;
  front: ReactNode;
  behind: readonly Readonly<{ key: string; art: ReactNode }>[];
}>;

function aceHand({ aces, earlier, reachedOn }: AceMilestoneReached): Hand {
  return {
    name: aces === 1 ? 'first-ace' : aceFinish(aces),
    light: 'rays-and-stars',
    front: <AceMilestoneCard aces={aces} reachedOn={reachedOn} />,
    behind: earlier
      .slice(-MOST_CARDS_BEHIND)
      .map((count) => ({ key: String(count), art: <EarlierAceCard aces={count} /> })),
  };
}

function deckHand({ metal, before, share }: DeckMetalReached): Hand {
  return {
    name: metal,
    light: lightOfMetal(metal),
    front: <DeckPlate metal={metal} share={share} />,
    behind: before ? [{ key: before, art: <div className="finish-card milestone-plate" data-metal={before} /> }] : [],
  };
}

function lightOfMetal(metal: DeckMetal): Light {
  if (metal === 'iron') return 'glow';
  return metal === 'black-steel' ? 'rays-and-stars' : 'faint-rays';
}

function Stars({ hasRoomLeft }: Readonly<{ hasRoomLeft: boolean }>) {
  return (
    <svg aria-hidden="true" className="milestone-stars" viewBox="-160 -110 320 220">
      {STARS_RIGHT.map((star) => (
        <path key={star.x} d={starShape(star)} />
      ))}
      {hasRoomLeft && (
        <g className="milestone-stars-left">
          {STARS_LEFT.map((star) => (
            <path key={star.x} d={starShape(star)} />
          ))}
        </g>
      )}
    </svg>
  );
}

function AceMilestoneCard({ aces, reachedOn }: Readonly<{ aces: number; reachedOn: string }>) {
  const finish = aceFinish(aces);
  const count = countText(aces);
  return (
    <div className="finish-card milestone-ace" data-finish={finish}>
      <GemHeart finish={finish} />
      <span className="milestone-ace-light" />
      <p data-length={count.length}>
        <b>{count}</b>
        <span>{aceNoun(aces)}</span>
        <time>{reachedOnDate(reachedOn)}</time>
      </p>
    </div>
  );
}

function EarlierAceCard({ aces }: Readonly<{ aces: number }>) {
  return (
    <div className="finish-card milestone-ace" data-finish={aceFinish(aces)}>
      <span className="milestone-ace-corner">{shortAceCount(aces)}</span>
    </div>
  );
}

function DeckPlate({ metal, share: { cards, keepers, aces } }: Readonly<Pick<DeckMetalReached, 'metal' | 'share'>>) {
  const isFull = metal === 'black-steel';
  const count = countText(isFull ? aces : keepers);
  return (
    <div className="finish-card milestone-plate" data-metal={metal}>
      {isFull ? (
        <span className="milestone-seal">
          <DiamondLineHeart />
        </span>
      ) : (
        <HeartMark className="milestone-mark" />
      )}
      <span>{isFull ? 'Aces' : 'Keepers'}</span>
      <p data-length={count.length}>
        <b>{count}</b>
        <span>of {countText(cards)}</span>
      </p>
      <span className="milestone-bar" style={{ '--deck-share': `${(100 * keepers) / cards}%` } as CSSProperties} />
    </div>
  );
}
