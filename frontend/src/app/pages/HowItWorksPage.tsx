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
        <Link to={SETS_PATH} className={`${indigoGlassButton} w-full md:ms-auto md:flex md:w-80`}>
          Browse reviewers
        </Link>
      }
    >
      <section>
        <h1 {...headingFocus} className="public-page-title text-balance outline-none">
          {REVIEW_STEPS_TITLE}
        </h1>
        <p className="mt-3 max-w-[58ch] text-body text-muted">{REVIEW_STEPS_INTRO}</p>
        <ReviewSteps />
      </section>
    </PageLayout>
  );
}
