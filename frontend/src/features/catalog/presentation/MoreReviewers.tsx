import { useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import type { PublicSet } from '../application/publicContent';
import { relatedReviewers } from '../application/relatedReviewers';
import { usePublicContentQueries } from './PublicContentProvider';
import { ReviewerTiles } from './ReviewerTiles';
import { useMediaQuery } from '../../../shared/ui/useMediaQuery';

const TABLET_OR_DESKTOP = '(min-width: 40rem) and (min-height: 40rem)';

/** A failed read leaves the page without this list, because the reviewer above works on its own. */
export function MoreReviewers({ publicSet, ready }: Readonly<{ publicSet: PublicSet; ready: boolean }>) {
  const headingId = useId();
  const hasRoom = useMediaQuery(TABLET_OR_DESKTOP);
  const { reviewerGroupsQuery } = usePublicContentQueries();
  const groups = useQuery({ ...reviewerGroupsQuery, enabled: hasRoom && ready });
  if (!hasRoom || !groups.data) return null;
  const { title, reviewers } = relatedReviewers(groups.data, publicSet);
  if (reviewers.length === 0) return null;
  return (
    <section aria-labelledby={headingId} className="more-reviewers loading-reveal">
      <h2 id={headingId} className="mb-3 text-section font-bold tracking-tight wrap-anywhere">
        {title}
      </h2>
      <ReviewerTiles reviewers={reviewers} />
    </section>
  );
}
