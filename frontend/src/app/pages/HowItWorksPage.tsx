import { pageTitle } from '../../shared/ui/LayoutParts';
import { Link } from 'react-router';
import { REVIEW_STEPS_INTRO, REVIEW_STEPS_TITLE, ReviewSteps } from '../../features/study/presentation/ReviewSteps';
import { SETS_PATH } from '../../shared/navigation/paths';
import { indigoGlassButton } from '../../shared/ui/buttonStyles';
import { HomeLink } from '../../shared/ui/HeaderLinks';
import { PageLayout } from '../../shared/ui/PageLayout';
import { useFocusOnMount } from '../../shared/ui/useFocusOnMount';

export function HowItWorksPage() {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  return (
    <PageLayout
      top={<HomeLink />}
      actions={
        <Link to={SETS_PATH} className={`${indigoGlassButton} w-full sm:w-auto`}>
          Browse reviewers
        </Link>
      }
    >
      <section className="how-it-works-guide @container pt-4 pb-2 sm:pt-8 sm:pb-0 lg:pt-12">
        <div className="how-it-works-intro rounded-card bg-highlight-soft p-compact-gutter sm:p-6">
          <h1 {...headingFocus} className={`${pageTitle} text-balance outline-none`}>
            {REVIEW_STEPS_TITLE}
          </h1>
          <p className="mt-3 text-body text-muted">{REVIEW_STEPS_INTRO}</p>
        </div>
        <div className="how-it-works-steps mt-4 rounded-card bg-surface p-compact-gutter shadow-card sm:p-6">
          <ReviewSteps />
        </div>
      </section>
    </PageLayout>
  );
}
