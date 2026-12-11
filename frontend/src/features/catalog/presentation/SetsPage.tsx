import { LinkedRowText } from './CollectionPreviewParts';
import { useQuery } from '@tanstack/react-query';
import { ChevronRight } from 'lucide-react';
import { Link } from 'react-router';
import type { PublicSet } from '../application/publicContent';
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

/** "Browse reviewers" opens this list. Each set opens its preview, where the trial starts. */
export function SetsPage() {
  usePageTitle('Reviewers');
  const { onboardingSetsQuery } = usePublicContentQueries();
  const publicSets = useQuery(onboardingSetsQuery);
  const session = usePublicSession();
  const top = (
    <>
      <HomeLink />
      <AccountHeaderLink />
    </>
  );

  if (publicSets.isError) {
    return <LoadFailed onRetry={() => void publicSets.refetch()} retrying={publicSets.isFetching} />;
  }
  if (publicSets.data?.length === 0) {
    return (
      <MessageScreen title="No reviewers are available right now.">
        <p>
          {session === 'signed-in'
            ? 'Create a deck in Library to study your own cards.'
            : 'Sign in to create your own deck in Library.'}
        </p>
      </MessageScreen>
    );
  }
  const items = publicSets.data ?? [];
  return (
    <PageLayout top={top}>
      <section>
        <h1 className="public-page-title">Reviewers</h1>
        <p className="mt-3 text-body text-muted">Try a five-card practice session.</p>
        {publicSets.isPending && (
          <WhenSlow>
            <LoadingPlaceholder kind="rows" blue className="mt-6">
              Loading reviewers…
            </LoadingPlaceholder>
          </WhenSlow>
        )}
        <ul
          aria-busy={publicSets.isPending}
          className={`reviewer-list mt-(--public-page-gap) grid gap-3 ${items.length > 0 ? 'loading-reveal' : ''}`}
        >
          {items.map((publicSet) => (
            <li key={publicSet.setKey} className="min-w-0">
              <SetChoice publicSet={publicSet} />
            </li>
          ))}
        </ul>
      </section>
    </PageLayout>
  );
}

function SetChoice({ publicSet }: Readonly<{ publicSet: PublicSet }>) {
  return (
    <Link
      to={setPath(publicSet.setKey)}
      className="reviewer-choice pearl-card-finish pressable flex h-full items-start gap-3 rounded-card p-(--public-card-padding)"
    >
      <ReviewerSubjectIcon subject={publicSet.subject} setKey={publicSet.setKey} />
      <LinkedRowText title={publicSet.title} description={publicSet.description} />
      <ChevronRight aria-hidden="true" size={20} className="shrink-0 self-center text-accent" />
    </Link>
  );
}
