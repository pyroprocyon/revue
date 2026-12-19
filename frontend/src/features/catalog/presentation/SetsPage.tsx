import { useQuery } from '@tanstack/react-query';
import { ChevronRight, BookOpen } from 'lucide-react';
import { useId } from 'react';
import { Link } from 'react-router';
import type { PublicSet, ReviewerGroup } from '../application/publicContent';
import { usePublicContentQueries } from './PublicContentProvider';
import { AccountHeaderLink, HomeLink } from '../../../shared/ui/HeaderLinks';
import { LoadFailed } from '../../../shared/ui/LoadFailed';
import { MessageScreen } from '../../../shared/ui/MessageScreen';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { LoadingPlaceholder } from '../../../shared/ui/LoadingFeedback';
import { PageLayout } from '../../../shared/ui/PageLayout';
import { usePageTitle } from '../../../shared/ui/usePageTitle';
import { setPath } from '../../../shared/navigation/paths';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import { ReviewerSubjectIcon } from './ReviewerSubjectIcon';

/** "Browse reviewers" opens this list of every public reviewer. Each one opens its preview, where the trial starts. */
export function SetsPage() {
  usePageTitle('Reviewers');
  const { reviewerGroupsQuery } = usePublicContentQueries();
  const reviewerGroups = useQuery(reviewerGroupsQuery);
  const session = usePublicSession();
  const top = (
    <>
      <HomeLink />
      <AccountHeaderLink />
    </>
  );

  if (reviewerGroups.isError) {
    return <LoadFailed onRetry={() => void reviewerGroups.refetch()} retrying={reviewerGroups.isFetching} />;
  }
  if (reviewerGroups.data?.length === 0) {
    return (
      <MessageScreen title="No reviewers are available right now" icon={BookOpen}>
        {session === 'signed-in'
          ? 'Create a deck in Library to study your own cards.'
          : 'Sign in to create your own deck in Library.'}
      </MessageScreen>
    );
  }
  const groups = reviewerGroups.data ?? [];
  return (
    <PageLayout top={top}>
      <section>
        <h1 className="public-page-title">Reviewers</h1>
        <p className="mt-3 text-body text-muted">Try a five-card practice session.</p>
        {reviewerGroups.isPending && (
          <WhenSlow>
            <LoadingPlaceholder kind="rows" blue className="mt-6">
              Loading reviewers…
            </LoadingPlaceholder>
          </WhenSlow>
        )}
        <div
          aria-busy={reviewerGroups.isPending}
          className={`reviewer-groups mt-(--public-page-gap) grid gap-x-5 gap-y-8 ${groups.length > 0 ? 'loading-reveal' : ''}`}
        >
          {groups.map((group) => (
            <ReviewerGroupSection key={group.title} group={group} titled={groups.length > 1} />
          ))}
        </div>
      </section>
    </PageLayout>
  );
}

function ReviewerGroupSection({ group, titled }: Readonly<{ group: ReviewerGroup; titled: boolean }>) {
  const headingId = useId();
  return (
    <section aria-labelledby={titled ? headingId : undefined} className="min-w-0">
      {titled && (
        <h2 id={headingId} className="mb-3 text-section font-bold tracking-tight wrap-anywhere">
          {group.title}
        </h2>
      )}
      <ul className="content-list reviewer-rows grid rounded-card pearl-card-finish p-1">
        {group.reviewers.map((publicSet) => (
          <li key={publicSet.setKey} className="grid min-w-0">
            <SetChoice publicSet={publicSet} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function SetChoice({ publicSet }: Readonly<{ publicSet: PublicSet }>) {
  return (
    <Link
      to={setPath(publicSet.setKey)}
      className="content-list-row reviewer-choice pressable grid min-w-0 items-center gap-3 py-3"
    >
      <ReviewerSubjectIcon subject={publicSet.subject} setKey={publicSet.setKey} />
      <span className="reviewer-choice-text min-w-0 wrap-anywhere">
        <span className="block text-body font-bold">{publicSet.title}</span>
        <span className="mt-1 block text-label text-muted">{publicSet.description}</span>
      </span>
      <ChevronRight aria-hidden="true" size={16} className="shrink-0 text-saved-set" />
    </Link>
  );
}
