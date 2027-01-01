import { CirclePause } from 'lucide-react';
import { Link } from 'react-router';
import { SETS_PATH } from '../../../shared/navigation/paths';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { FormLayout } from '../../../shared/ui/FormLayout';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { IconTile } from '../../../shared/ui/IconTile';
import { PolicyLinks } from '../../../shared/ui/PolicyLinks';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { savesDeckAfterSignIn } from './savesDeckAfterSignIn';
import { SignInInstead } from './SignInInstead';

const REFUSALS = {
  'not-created': 'Your account wasn’t created. ',
  'may-exist': 'Your earlier try may have created your account, so try signing in first. ',
};

export type SignupRefusal = keyof typeof REFUSALS;

type SignupPausedPageProps = Readonly<{ returnTo: string | null; refusal?: SignupRefusal | null }>;

export function SignupPausedPage({ returnTo, refusal }: SignupPausedPageProps) {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  return (
    <FormLayout top={<HomeLink />} footer={<PolicyLinks />}>
      <div className="mt-2 grid justify-items-center text-center">
        <IconTile icon={CirclePause} />
        <h1 {...headingFocus} className="public-page-title text-balance outline-none">
          New accounts are paused for now
        </h1>
        <p className="mt-3 text-body text-balance text-muted">
          {refusal && REFUSALS[refusal]}
          Revue can only take so many students right now, so please check back another day.
        </p>
        <p className="mt-3 text-body text-balance text-muted">
          {savesDeckAfterSignIn(returnTo)
            ? 'Your classmate’s link keeps working, so you can save the deck later.'
            : 'You can still try 5 cards from any reviewer, no account needed.'}
        </p>
      </div>
      <Link to={SETS_PATH} className={`${indigoGlassButton} mt-5 w-full`}>
        Browse reviewers
      </Link>
      <SignInInstead returnTo={returnTo} />
    </FormLayout>
  );
}
