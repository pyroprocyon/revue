import { useQueryClient } from '@tanstack/react-query';
import { LogOut, UserRound } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useNavigate, useOutletContext } from 'react-router';
import type { AccountProfile } from '../application/account';
import { AppearanceSetting } from './AppearanceSetting';
import { DailyNewCardSettings } from './DailyNewCardSettings';
import { DeleteAccount } from './DeleteAccount';
import { InstallRevue } from './InstallRevue';
import { useAccountGateway } from './AccountProvider';
import {
  destructiveGlassOutlineButton,
  pairedButton,
  neutralGlassOutlineButton,
  textButton,
} from '../../../shared/ui/buttonStyles';
import { SIGN_IN_PATH } from '../../../shared/navigation/paths';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';

const signOutScrollMargin = 'scroll-mb-24 sm:scroll-mb-4';
const confirmationButton = `${signOutScrollMargin} ${pairedButton}`;

export function AccountPage() {
  const gateway = useAccountGateway();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const profile = useOutletContext<AccountProfile>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState<'sign-out' | 'delete' | null>(null);
  const confirming = question === 'sign-out';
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

  // A request reports its result inside its own question, so the other question waits until it finishes.
  function ask(next: 'sign-out' | 'delete') {
    if (busy) return;
    setError('');
    setQuestion(next);
  }

  function closeConfirmation() {
    if (busy) return;
    returnFocus.current = true;
    setQuestion(null);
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
              <dt className="text-label text-muted">Username</dt>
              <dd className="text-section font-bold tracking-tight wrap-anywhere">{profile.username}</dd>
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
            {error && <ProblemMessage className="mt-3">{error}</ProblemMessage>}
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
          <div className="flex justify-end px-2 py-1 sm:px-3">
            <button
              type="button"
              className={`${textButton} aria-disabled:text-muted ${signOutScrollMargin}`}
              ref={trigger}
              aria-disabled={busy}
              onClick={() => ask('sign-out')}
            >
              <LogOut aria-hidden="true" className="size-4 shrink-0" />
              Sign out
            </button>
          </div>
        )}
      </div>
      <InstallRevue />
      <DeleteAccount
        key={`delete-${profile.username}`}
        username={profile.username}
        open={question === 'delete'}
        busy={busy}
        onBusyChange={setBusy}
        onOpen={() => ask('delete')}
        onClose={() => setQuestion(null)}
      />
    </WorkspacePage>
  );
}
