import { GemHeart } from '../GemHeart';

const CARDS_STILL_ASKED = 3;

type NextReviewsProps = Readonly<{
  id?: string;
  /** Keeps its room but stays hidden, so the Ace doesn't move when it turns over. */
  waiting?: boolean;
}>;

export function NextReviews({ id, waiting = false }: NextReviewsProps) {
  return (
    <div id={id} className="story-next-reviews" data-waiting={waiting || undefined}>
      <div>
        <p>Your next reviews</p>
        <div aria-hidden="true" className="story-small-cards">
          {Array.from({ length: CARDS_STILL_ASKED }, (_, card) => (
            <span key={card} className="story-small-review" />
          ))}
          <span className="story-small-gap" />
        </div>
      </div>
      <div>
        <p>
          <b>Off for a month or more</b>
        </p>
        <div aria-hidden="true" className="story-small-cards">
          <span className="story-small-ace" data-finish="deep-indigo">
            <GemHeart finish="deep-indigo" />
          </span>
        </div>
      </div>
    </div>
  );
}
