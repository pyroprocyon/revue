import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import type { PublicSet } from '../application/publicContent';
import { ReviewerSubjectIcon } from './ReviewerSubjectIcon';
import { setPath } from '../../../shared/navigation/paths';

export function ReviewerRows({ reviewers }: Readonly<{ reviewers: PublicSet[] }>) {
  return (
    <ul className="content-list reviewer-rows grid rounded-card pearl-card-finish p-1">
      {reviewers.map((reviewer) => (
        <li key={reviewer.setKey} className="grid min-w-0">
          <ReviewerRow reviewer={reviewer} />
        </li>
      ))}
    </ul>
  );
}

function ReviewerRow({ reviewer }: Readonly<{ reviewer: PublicSet }>) {
  return (
    <Link
      to={setPath(reviewer.setKey)}
      className="content-list-row reviewer-choice pressable grid min-w-0 items-center gap-3 py-3"
    >
      <ReviewerSubjectIcon subject={reviewer.subject} setKey={reviewer.setKey} />
      <span className="reviewer-choice-text min-w-0 wrap-anywhere">
        <span className="block text-body font-bold">{reviewer.title}</span>
        <span className="mt-1 block text-label text-muted">{reviewer.description}</span>
      </span>
      <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-saved-set" />
    </Link>
  );
}
