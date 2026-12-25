import './deck-metals.css';
import './exam-aces.css';
import './exam-hand.css';
import { useEffect, useId, useState, type AnimationEvent } from 'react';
import { countText } from '../../../shared/ui/cardCount';
import { aceBadge, deckMetal, type AceShare } from '../application/examAces';
import type { Exam } from '../application/exams';
import { aceNoun, keeperNoun } from './acePresentation';
import { handWasDealt, rememberDealtHand } from './dealtHands';
import { examNoun } from './examPresentation';
import { HeartMark } from './RevueHeart';

/** A past exam's Keepers and Aces as two cards, as they were on exam day. */
export function ExamHand({
  username,
  exam: { id, type },
  hand,
}: Readonly<{ username: string; exam: Exam; hand: AceShare }>) {
  const headingId = useId();
  const [dealing, setDealing] = useState(() => !handWasDealt(username, id));
  useEffect(() => rememberDealtHand(username, id), [username, id]);

  /** A deal left in the page would play again when the session check closes and reopens the sheet. */
  function endDeal({ currentTarget }: AnimationEvent<HTMLElement>) {
    if (!currentTarget.getAnimations?.({ subtree: true }).length) setDealing(false);
  }

  const { keepers, aces } = hand;
  return (
    <section
      aria-labelledby={headingId}
      className="exam-hand"
      data-dealing={dealing || undefined}
      onAnimationEnd={endDeal}
    >
      <div className="exam-hand-words">
        <h3 id={headingId}>Your hand on {examNoun(type)} day</h3>
        <p>
          {aces > 0
            ? 'Keepers can wait a week for a review. Aces can wait a month.'
            : 'A Keeper can wait a week or more for its next review.'}
        </p>
      </div>
      <div className="exam-hand-cards">
        <p className="deck-plate exam-hand-card" data-metal={deckMetal(hand)}>
          <CardFace count={keepers} noun={keeperNoun(keepers)} />
        </p>
        {aces > 0 && (
          <p className="ace-tag exam-hand-card" data-badge={aceBadge(hand)}>
            <CardFace count={aces} noun={aceNoun(aces)} />
          </p>
        )}
      </div>
    </section>
  );
}

function CardFace({ count, noun }: Readonly<{ count: number; noun: string }>) {
  return (
    <>
      <HeartMark className="exam-hand-mark" />
      <b data-long={count > 999 || undefined}>{countText(count)}</b> <span>{noun}</span>
    </>
  );
}
