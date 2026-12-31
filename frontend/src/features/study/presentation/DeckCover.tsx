import './study-page.css';
import './flash-card.css';
import './deck-cover.css';
import { ArrowRight } from 'lucide-react';
import { useEffect, useRef, type ReactNode } from 'react';
import type { SharedDeck, SharedTest } from '../../catalog/application/sharedDeck';
import { blueAccentButton } from '../../../shared/ui/buttonStyles';
import { cardNoun, countText, NON_BREAKING_SPACE } from '../../../shared/ui/cardCount';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { rememberCover } from './cardLight';
import { dateFormat } from './dateFormat';

type DeckCoverProps = Readonly<{ deck: SharedDeck; owned: boolean; note: string; action: ReactNode }>;

/** A shared deck before its first card: a study card with the deck's name on it, in the place the first card takes. */
export function DeckCover({ deck, owned, note, action }: DeckCoverProps) {
  const dock = useRef<HTMLDivElement>(null);
  useActionFrame(dock);
  const { nextTest } = deck;
  return (
    <div data-trial className="review-flow loading-reveal pt-(--review-card-top-gap) pb-4 sm:pb-6">
      <div className="active-review-card relative flex flex-1 flex-col">
        <div className="review-card-content screen-enter">
          <div className="review-card-frame">
            <div className="grid flex-1">
              <section className="review-face review-back revealed-answer-surface deck-cover">
                <p className="review-side-label">
                  {countText(deck.cardCount)}
                  {NON_BREAKING_SPACE}
                  {cardNoun(deck.cardCount)}
                </p>
                <div className="deck-cover-name">
                  <h1>{deck.title}</h1>
                  <p>{owned ? 'Your deck · Link is on' : `From ${deck.sharer}`}</p>
                </div>
                {nextTest && (
                  <div className="deck-cover-test">
                    <TestDateTile date={nextTest.date} />
                    <p>{testDistanceText(nextTest)}</p>
                  </div>
                )}
                <span className="review-face-rim" />
                <span className="review-face-shade" />
              </section>
            </div>
          </div>
          <div className="review-card-controls mt-3 short-phone:mt-2 sm:mt-4">
            <p className="grid min-h-target place-items-center text-center text-label font-medium text-muted-on-page">
              {note}
            </p>
          </div>
        </div>
        <div ref={dock} className="review-dock mt-2">
          {action}
        </div>
      </div>
    </div>
  );
}

export const coverButton = `${blueAccentButton} w-full [--focus-ring-color:var(--color-saved-set)]`;

type TryButtonProps = Readonly<{ cardCount: number; takesFocus: boolean; onTry: () => void }>;

export function TryButton({ cardCount, takesFocus, onTry }: TryButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (takesFocus) button.current?.focus({ preventScroll: true });
  }, [takesFocus]);
  return (
    <button
      ref={button}
      type="button"
      className={`${coverButton} pointer-coarse:active:transform-none!`}
      onClick={(event) => {
        rememberCover(event.currentTarget.closest('.active-review-card')?.querySelector('.review-card-frame') ?? null);
        onTry();
      }}
    >
      Try {cardCount} cards
      <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
    </button>
  );
}

const monthText = dateFormat({ month: 'short' });
const dayOfMonthText = dateFormat({ day: 'numeric' });
const fullDateText = dateFormat({ weekday: 'long', month: 'long', day: 'numeric' });

function TestDateTile({ date }: Readonly<{ date: string }>) {
  return (
    <time dateTime={date} className="test-date-tile">
      <span className="sr-only">{fullDateText(date)}</span>
      <span aria-hidden="true">{monthText(date)}</span>
      <b aria-hidden="true">{dayOfMonthText(date)}</b>
    </time>
  );
}

function testDistanceText({ type, daysLeft }: SharedTest) {
  const noun = type === 'QUIZ' ? 'Quiz' : 'Exam';
  if (daysLeft === 0) return `${noun} today`;
  return daysLeft === 1 ? `${noun} tomorrow` : `${noun} in ${daysLeft} days`;
}
