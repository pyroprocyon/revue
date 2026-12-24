import { Link } from 'react-router';
import { signInPath } from '../../../shared/navigation/paths';
import { textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';

export function SignInInstead({ returnTo }: Readonly<{ returnTo: string | null }>) {
  return (
    <p className="mt-3 text-center text-label text-muted">
      Already have an account?{' '}
      <Link to={signInPath(returnTo)} className={`${textLink} ${textLinkTarget}`}>
        Sign in
      </Link>
    </p>
  );
}
