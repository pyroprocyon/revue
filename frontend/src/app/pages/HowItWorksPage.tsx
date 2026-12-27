import { usePrefetchQuery } from '@tanstack/react-query';
import { useEffect } from 'react';
import { Link } from 'react-router';
import { usePublicContentQueries } from '../../features/catalog/presentation/PublicContentProvider';
import type { StoryEnding } from '../../features/study/presentation/how-it-works/EndingScreen';
import { HowItWorksStory } from '../../features/study/presentation/how-it-works/HowItWorksStory';
import { SETS_PATH, TODAY_PATH } from '../../shared/navigation/paths';
import { usePublicSession } from '../../shared/navigation/publicSession';
import { indigoGlassButton } from '../../shared/ui/buttonStyles';

const FOR_A_LEARNER: StoryEnding = {
  text: 'The questions you remember for weeks become Aces.',
  link: (
    <Link to={TODAY_PATH} className={indigoGlassButton}>
      Go to Today
    </Link>
  ),
};

type PreloadProps = Readonly<{ preloadSetsPage: () => Promise<unknown> }>;

export function HowItWorksPage({ preloadSetsPage }: PreloadProps) {
  const forAGuest: StoryEnding = {
    text: 'Try some questions. With a free account, the ones you remember for weeks become Aces.',
    link: <BrowseReviewersLink preloadSetsPage={preloadSetsPage} />,
  };
  return <HowItWorksStory ending={usePublicSession() === 'signed-in' ? FOR_A_LEARNER : forAGuest} />;
}

/** Loads the reviewers while the last screen is read, so the tap doesn't wait for the page and then its list. */
function BrowseReviewersLink({ preloadSetsPage }: PreloadProps) {
  const { reviewerGroupsQuery } = usePublicContentQueries();
  usePrefetchQuery(reviewerGroupsQuery);
  useEffect(() => {
    void preloadSetsPage().catch(() => undefined);
  }, [preloadSetsPage]);
  return (
    <Link to={SETS_PATH} className={indigoGlassButton}>
      Browse reviewers
    </Link>
  );
}
