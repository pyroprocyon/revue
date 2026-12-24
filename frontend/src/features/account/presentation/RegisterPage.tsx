import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, Navigate } from 'react-router';
import { JOIN_PATH, pathWithReturnTo, signInPath } from '../../../shared/navigation/paths';
import { textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { LoadFailed } from '../../../shared/ui/LoadFailed';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { AccountForm } from './AccountForm';
import { useAccountGateway } from './AccountProvider';
import { SignupPausedPage, type SignupRefusal } from './SignupPausedPage';
import { useSignupCheck } from './useSignupCheck';
import { useSignupPaused } from './useSignupPaused';
import { useSignupReturnPath } from './useSignupReturnPath';

function SignupForm({ onPaused }: Readonly<{ onPaused: (refusal: SignupRefusal) => void }>) {
  return <AccountForm register signupCheck={useSignupCheck()} onSignupPaused={onPaused} />;
}

export function RegisterPage() {
  const gateway = useAccountGateway();
  const signup = useSignupPaused();
  const [refusal, setRefusal] = useState<SignupRefusal | null>(null);
  const grant = useQuery({
    queryKey: ['signup-grant'],
    queryFn: ({ signal }) => gateway.hasSignupGrant(signal),
    gcTime: 0,
    networkMode: 'always',
    retry: false,
    refetchOnWindowFocus: false,
  });
  const returnTo = useSignupReturnPath(grant.data !== false);

  if (signup.paused || refusal) return <SignupPausedPage returnTo={returnTo} refusal={refusal} />;
  if (grant.data === true && !signup.checking) return <SignupForm onPaused={setRefusal} />;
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
