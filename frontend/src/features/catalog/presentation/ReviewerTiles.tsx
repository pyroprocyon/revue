import './reviewer-tiles.css';
import { ChevronRight } from 'lucide-react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router';
import { setPath } from '../../../shared/navigation/paths';
import type { PublicSet } from '../application/publicContent';
import { ReviewerSubjectIcon } from './ReviewerSubjectIcon';

const MOST_TILES_IN_ONE_ROW = 5;
const TILES_PER_TABLET_ROW = 3;

export function ReviewerTiles({ reviewers }: Readonly<{ reviewers: PublicSet[] }>) {
  const count = reviewers.length;
  return (
    <ul
      className="reviewer-tiles"
      data-one-row={count <= MOST_TILES_IN_ONE_ROW || undefined}
      data-tiles-left-over={count > TILES_PER_TABLET_ROW ? count % TILES_PER_TABLET_ROW : undefined}
      style={{ '--tiles-in-row': Math.max(count, TILES_PER_TABLET_ROW) } as CSSProperties}
    >
      {reviewers.map((reviewer) => (
        <li key={reviewer.setKey} className="grid min-w-0">
          <ReviewerTile reviewer={reviewer} />
        </li>
      ))}
    </ul>
  );
}

function ReviewerTile({ reviewer: { setKey, subject, title, description } }: Readonly<{ reviewer: PublicSet }>) {
  return (
    <Link to={setPath(setKey)} className="reviewer-tile pressable grid min-w-0 rounded-control">
      <span className="reviewer-tile-surface pearl-tile grid rounded-control">
        <ReviewerSubjectIcon subject={subject} setKey={setKey} />
        <span className="reviewer-tile-text min-w-0 wrap-anywhere">
          <span className="block text-body font-bold">{title}</span>
          <span className="mt-1 block text-label text-muted">{description}</span>
        </span>
        <ChevronRight aria-hidden="true" size={16} className="reviewer-tile-arrow shrink-0 text-saved-set" />
      </span>
    </Link>
  );
}
