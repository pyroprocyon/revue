import { textLinkTarget } from '../../../shared/ui/buttonStyles';
import { SupportLink } from '../../../shared/ui/SupportLink';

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

export function ForgottenPassword({ className }: Readonly<{ className: string }>) {
  return (
    <p className={`flex flex-wrap items-center gap-x-2 text-label text-muted ${className}`}>
      Forgot your password?
      <SupportLink className={`${textLinkTarget} -mx-2`}>Contact support</SupportLink>
    </p>
  );
}
