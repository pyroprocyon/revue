import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router';
import { ACCOUNT_PATH, FORGOT_PASSWORD_PATH, pathWithReturnTo } from '../../../shared/navigation/paths';
import type { RouteState } from '../../../shared/navigation/routeState';
import { textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { recoveryEmailQuery } from '../application/recoveryEmailQuery';
import { useAccountGateway } from './AccountProvider';

export type PasswordFormProblem =
  'wrong-password' | 'rate-limited' | 'session-changed' | 'outdated-page' | 'unchanged' | 'unconfirmed';

/** The same words in every form that asks for the password. `nothingDone` names what this form didn't do. */
export function passwordProblemText(
  problem: PasswordFormProblem,
  { waitLabel, nothingDone }: { waitLabel: string | undefined; nothingDone: string },
) {
  switch (problem) {
    case 'wrong-password':
      return 'That password isn’t right.';
    case 'rate-limited':
      if (!waitLabel) return 'You can try again now. Your account hasn’t changed.';
      // Hidden from screen readers, which would otherwise read the alert again every second.
      return (
        <>
          Too many tries. You can try again <span aria-hidden="true">in {waitLabel}</span>
          <span className="sr-only">soon</span>. Your account hasn’t changed.
        </>
      );
    case 'session-changed':
      return `Your sign-in changed in another tab, so ${nothingDone}. Try again.`;
    case 'outdated-page':
      return `Revue changed while this page was open, so ${nothingDone}. Go to Today, then try again later.`;
    case 'unchanged':
      return 'We couldn’t reach Revue. Your account hasn’t changed. Check your connection and try again.';
    case 'unconfirmed':
      return 'We couldn’t confirm the request. Check your connection and try again.';
  }
}

const wayOut = `${textLinkTarget} -mx-2`;

export function ForgottenPassword({ username, className }: Readonly<{ username: string; className: string }>) {
  const gateway = useAccountGateway();
  // Account's Recovery email row already keeps this answer up to date.
  const { data: email } = useQuery({ ...recoveryEmailQuery(gateway, username), refetchOnMount: false });
  const canGetCode = email?.available && email.verified !== null;
  const state: RouteState = { accountName: username };
  return (
    <p className={`flex flex-wrap items-center gap-x-2 text-label text-muted ${className}`}>
      Forgot your password?
      {canGetCode ? (
        <Link
          to={pathWithReturnTo(FORGOT_PASSWORD_PATH, ACCOUNT_PATH)}
          state={state}
          className={`${textLink} ${wayOut}`}
        >
          Reset by email
        </Link>
      ) : (
        <SupportLink className={wayOut}>Contact support</SupportLink>
      )}
    </p>
  );
}
