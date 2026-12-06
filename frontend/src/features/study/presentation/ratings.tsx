// The four recall ratings, shared by the trial's rating buttons and the landing page's sample.
// They are the grades the scheduler uses, from weakest to strongest recall; "Again" shows as Missed.

import type { LucideIcon } from 'lucide-react';
import { RATING_MEANINGS, type Rating } from '../domain/ratings';
export type { Rating } from '../domain/ratings';

type RatingDetails = {
  label: string;
  meaning: string;
  /** 1 to 4: how many parts of the meter are filled. */
  level: number;
  paletteClass: string;
};

// The level shows three ways: the label, the meter and the color.
export const RATINGS: Record<Rating, RatingDetails> = {
  again: {
    ...RATING_MEANINGS.again,
    paletteClass: '[--rating-tint:var(--color-missed-soft)] [--rating-ink:var(--color-missed)]',
  },
  hard: {
    ...RATING_MEANINGS.hard,
    paletteClass: '[--rating-tint:var(--color-hard-soft)] [--rating-ink:var(--color-hard)]',
  },
  good: {
    ...RATING_MEANINGS.good,
    paletteClass: '[--rating-tint:var(--color-good-soft)] [--rating-ink:var(--color-good)]',
  },
  easy: {
    ...RATING_MEANINGS.easy,
    paletteClass: '[--rating-tint:var(--color-easy-soft)] [--rating-ink:var(--color-easy)]',
  },
};

export const RATINGS_IN_ORDER: Rating[] = ['again', 'hard', 'good', 'easy'];

/** A four-quadrant ring fills clockwise as recall gets stronger. */
export function RecallMeter({ rating }: Readonly<{ rating: Rating }>) {
  const { level } = RATINGS[rating];
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="size-6 shrink-0">
      {[0, 1, 2, 3].map((quadrant) => (
        <path
          key={quadrant}
          d="M13 2 A10 10 0 0 1 22 11 L18 11 A6 6 0 0 0 13 6 Z"
          transform={`rotate(${quadrant * 90} 12 12)`}
          className={quadrant < level ? 'fill-(--rating-ink)' : 'fill-ink/15'}
        />
      ))}
    </svg>
  );
}

export function RatingTag({ rating, icon: Icon }: Readonly<{ rating: Rating; icon?: LucideIcon }>) {
  const { label, meaning, paletteClass } = RATINGS[rating];
  return (
    <p
      className={`inline-flex items-center gap-2 rounded-control bg-(--rating-tint) px-2 py-1 max-lg:text-label lg:gap-2.5 lg:px-3 lg:py-2 ${paletteClass}`}
    >
      {Icon ? <Icon aria-hidden="true" className="size-6 shrink-0" /> : <RecallMeter rating={rating} />}
      <span>
        <span className="sr-only">Rated </span>
        <span className="font-bold">{label}</span>
        <span className="text-muted">: {meaning}</span>
      </span>
    </p>
  );
}
