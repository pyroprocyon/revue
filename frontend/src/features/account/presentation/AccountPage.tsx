import { useQueryClient } from '@tanstack/react-query';
import { LogOut, UserRound } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate, useOutletContext } from 'react-router';
import type { AccountProfile } from '../application/account';
import { AppearanceSetting } from './AppearanceSetting';
import { DailyNewCardSettings } from './DailyNewCardSettings';
import { InstallRevue } from './InstallRevue';
import { useAccountGateway } from './AccountProvider';
import {
  accountLink,
  destructiveGlassOutlineButton,
  inlineConfirmationButton,
  neutralGlassOutlineButton,
} from '../../../shared/ui/buttonStyles';
import { SIGN_IN_PATH } from '../../../shared/navigation/paths';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';

const signOutScrollMargin = 'scroll-mb-24 sm:scroll-mb-4';
const confirmationButton = `${signOutScrollMargin} ${inlineConfirmationButton} aria-disabled:cursor-wait aria-disabled:opacity-60`;

export function AccountPage() {
  const gateway = useAccountGateway();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const profile = useOutletContext<AccountProfile>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const stay = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useLayoutEffect(() => {
    if (confirming) {
      stay.current?.focus({ preventScroll: true });
      stay.current?.closest('section')?.scrollIntoView?.({ block: 'nearest' });
      stay.current?.scrollIntoView?.({ block: 'nearest' });
    } else if (returnFocus.current) {
      trigger.current?.scrollIntoView?.({ block: 'nearest' });
      trigger.current?.focus({ preventScroll: true });
      returnFocus.current = false;
    }
  }, [confirming]);

  function closeConfirmation() {
    if (busy) return;
    returnFocus.current = true;
    setConfirming(false);
  }

  function closeOnEscape(event: KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    closeConfirmation();
  }

  async function signOut() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await gateway.signOut();
      queryClient.clear();
      await navigate(SIGN_IN_PATH, { replace: true });
    } catch {
      setError('We could not confirm sign-out. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspacePage title="Your account" className="settings-page">
      <div className="account-settings-group screen-enter rounded-card pearl-card">
        <div className="p-4 sm:p-5">
          <div className="flex min-w-0 flex-wrap items-center gap-3">
            <span className="grid size-13 shrink-0 place-items-center rounded-inset bg-accent-soft text-accent">
              <UserRound aria-hidden="true" className="size-6" />
            </span>
            <dl className="min-w-0 flex-1 basis-24">
              <dt className="text-support text-muted">Username</dt>
              <dd className="text-[1.375rem] leading-tight font-bold tracking-tight wrap-anywhere">
                {profile.username}
              </dd>
            </dl>
          </div>
        </div>
        <DailyNewCardSettings key={profile.username} username={profile.username} />
        <AppearanceSetting />
        {confirming ? (
          <section
            aria-labelledby="sign-out-title"
            aria-describedby="sign-out-description"
            aria-busy={busy}
            className={`${signOutScrollMargin} p-4 sm:p-5`}
          >
            <InlineConfirmationHeading
              as="h2"
              titleId="sign-out-title"
              descriptionId="sign-out-description"
              title="Sign out of Revue?"
              descriptionClassName="mt-2 text-body"
            >
              You’ll need to sign in again to continue studying with this account.
            </InlineConfirmationHeading>
            {error && (
              <p role="alert" className="mt-3">
                <InlineWarning>{error}</InlineWarning>
              </p>
            )}
            <InlineConfirmationActions className="mt-4">
              <button
                ref={stay}
                type="button"
                className={`${neutralGlassOutlineButton} ${confirmationButton}`}
                aria-disabled={busy}
                onClick={closeConfirmation}
                onKeyDown={closeOnEscape}
              >
                Stay signed in
              </button>
              <button
                type="button"
                className={`${destructiveGlassOutlineButton} ${confirmationButton}`}
                aria-disabled={busy}
                onClick={() => void signOut()}
                onKeyDown={closeOnEscape}
              >
                <LogOut aria-hidden="true" className="size-4 shrink-0" />
                {busy ? 'Signing out…' : 'Sign out'}
              </button>
            </InlineConfirmationActions>
          </section>
        ) : (
          <div className="flex justify-end px-1 py-1 sm:px-2">
            <button
              type="button"
              className={`${accountLink} ${signOutScrollMargin} gap-1.5 @max-[12rem]:px-2!`}
              ref={trigger}
              onClick={() => {
                setError('');
                setConfirming(true);
              }}
            >
              <LogOut aria-hidden="true" className="size-4 shrink-0" />
              Sign out
            </button>
          </div>
        )}
      </div>
      <InstallRevue />
    </WorkspacePage>
  );
}
