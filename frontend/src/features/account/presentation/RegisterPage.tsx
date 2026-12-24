import { useQuery } from '@tanstack/react-query';
import { Link, Navigate } from 'react-router';
import { JOIN_PATH, pathWithReturnTo, signInPath } from '../../../shared/navigation/paths';
import { textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { LoadFailed } from '../../../shared/ui/LoadFailed';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { AccountForm } from './AccountForm';
import { useAccountGateway } from './AccountProvider';
import { useSignupCheck } from './useSignupCheck';
import { useSignupReturnPath } from './useSignupReturnPath';

function SignupForm() {
  return <AccountForm register signupCheck={useSignupCheck()} />;
}

export function RegisterPage() {
  const gateway = useAccountGateway();
  const grant = useQuery({
    queryKey: ['signup-grant'],
    queryFn: ({ signal }) => gateway.hasSignupGrant(signal),
    gcTime: 0,
    networkMode: 'always',
    retry: false,
    refetchOnWindowFocus: false,
  });
  const returnTo = useSignupReturnPath(grant.data !== false);

  if (grant.data === true) return <SignupForm />;
  if (grant.data === false) return <Navigate to={pathWithReturnTo(JOIN_PATH, returnTo)} replace />;
  if (grant.isError) {
    return (
      <LoadFailed
        onRetry={() => void grant.refetch()}
        retrying={grant.isFetching}
        recoveryAction={
          <Link to={signInPath(returnTo)} className={`${textLink} ${textLinkTarget}`}>
            Sign in
          </Link>
        }
      />
    );
  }
  return (
    <WhenSlow>
      <LoadingStatus className="mx-auto mt-8 w-fit">Checking your invitation…</LoadingStatus>
    </WhenSlow>
  );
}
