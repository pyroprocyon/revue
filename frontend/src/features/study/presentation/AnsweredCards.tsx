import './answered-cards.css';
import type { CSSProperties } from 'react';
import { RATINGS, RecallMeter, type Rating } from './ratings';

type AnsweredCardsProps = Readonly<{ cards: readonly { key: string }[]; ratings: readonly Rating[] }>;

/** The cards just answered, in order, each in its rating's color. The schedule below says the same in words. */
export function AnsweredCards({ cards, ratings }: AnsweredCardsProps) {
  return (
    <ul aria-hidden="true" className="answered-cards" style={{ '--card-count': cards.length } as CSSProperties}>
      {cards.map(({ key }, index) => (
        <li key={key} className={RATINGS[ratings[index]].paletteClass} style={{ '--card': index } as CSSProperties}>
          <RecallMeter rating={ratings[index]} />
        </li>
      ))}
    </ul>
  );
}
