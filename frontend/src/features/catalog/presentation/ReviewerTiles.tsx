import './reviewer-tiles.css';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import { setPath } from '../../../shared/navigation/paths';
import type { PublicSet } from '../application/publicContent';
import { ReviewerSubjectIcon } from './ReviewerSubjectIcon';

const TILES_PER_ROW = 3;

type ReviewerTilesProps = Readonly<{
  reviewers: PublicSet[];
  /** The first group's tiles are bigger, so a new visitor sees where to start. */
  comesFirst?: boolean;
}>;

export function ReviewerTiles({ reviewers, comesFirst = false }: ReviewerTilesProps) {
  const count = reviewers.length;
  return (
    <ul
      className="reviewer-tiles"
      data-comes-first={comesFirst || undefined}
      data-tiles-left-over={count > TILES_PER_ROW ? count % TILES_PER_ROW : undefined}
    >
      {reviewers.map((reviewer) => (
        <li key={reviewer.setKey} className="grid min-w-0">
          <ReviewerTile reviewer={reviewer} leads={comesFirst} />
        </li>
      ))}
    </ul>
  );
}

function ReviewerTile({ reviewer, leads }: Readonly<{ reviewer: PublicSet; leads: boolean }>) {
  const { setKey, subject, title, description } = reviewer;
  return (
    <Link to={setPath(setKey)} className="reviewer-tile pressable grid min-w-0 rounded-control">
      <span className="reviewer-tile-surface pearl-tile grid rounded-control">
        <ReviewerSubjectIcon subject={subject} setKey={setKey} look={leads ? 'lead' : 'glass'} />
        <span className="reviewer-tile-text min-w-0 wrap-anywhere">
          <span className="reviewer-tile-title block text-body font-bold">{title}</span>
          <span className="reviewer-tile-description mt-1 block text-label text-muted">{description}</span>
        </span>
        <ChevronRight aria-hidden="true" size={16} className="reviewer-tile-arrow shrink-0 text-saved-set" />
      </span>
    </Link>
  );
}
