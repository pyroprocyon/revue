import { Link } from 'react-router';
import { SETS_PATH, SIGN_IN_PATH } from '../../../shared/navigation/paths';
import { indigoGlassButton, textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { FormLayout } from '../../../shared/ui/FormLayout';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';

export function JoinPage() {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  return (
    <FormLayout
      top={
        <div className="mx-auto">
          <HomeLink />
        </div>
      }
    >
      <h1 {...headingFocus} className="text-title font-extrabold tracking-tight text-balance outline-none">
        You’ll need an invitation
      </h1>
      <p className="mt-2.5 text-body text-muted">Open the invitation link you received to create an account.</p>
      <section className="mt-5 grid gap-2 rounded-control border border-line bg-linear-[150deg,var(--color-surface),var(--color-accent-soft)] p-4">
        <h2 className="text-body font-[750]">Practice without an account</h2>
        <p className="text-support text-muted">Try a few cards and see how review works.</p>
        <Link to={SETS_PATH} className={`${indigoGlassButton} mt-0.5 w-full`}>
          Browse reviewers
        </Link>
      </section>
      <div className="mt-2 text-center">
        <p className="text-support text-muted">Already have an account?</p>
        <Link to={SIGN_IN_PATH} className={`${textLink} ${textLinkTarget} text-support`}>
          Sign in
        </Link>
      </div>
    </FormLayout>
  );
}
