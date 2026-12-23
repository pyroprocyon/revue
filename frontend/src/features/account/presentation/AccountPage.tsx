import { useQueryClient } from '@tanstack/react-query';
import { LogOut, UserRound } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation, useNavigate, useOutletContext } from 'react-router';
import type { AccountProfile } from '../application/account';
import { AppearanceSetting } from './AppearanceSetting';
import { DailyNewCardSettings } from './DailyNewCardSettings';
import { DeleteAccount } from './DeleteAccount';
import { InstallRevue } from './InstallRevue';
import { PasswordSetting } from './PasswordSetting';
import { RecoveryEmailSetting } from './RecoveryEmailSetting';
import { useAccountGateway } from './AccountProvider';
import { forgetResetCodeRequest } from './resetCodeRequest';
import {
  destructiveGlassOutlineButton,
  pairedButton,
  neutralGlassOutlineButton,
  textButton,
} from '../../../shared/ui/buttonStyles';
import { DAILY_NEW_CARDS_ID, RECOVERY_EMAIL_HASH, SIGN_IN_PATH } from '../../../shared/navigation/paths';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { WorkspacePage } from '../../../shared/ui/WorkspacePage';

const signOutScrollMargin = 'scroll-mb-24 sm:scroll-mb-4';
const confirmationButton = `${signOutScrollMargin} ${pairedButton}`;

type AccountItem = 'daily-new-cards' | 'appearance' | 'install' | 'password' | 'recovery-email' | 'sign-out' | 'delete';

function itemNamedBy(hash: string): AccountItem | null {
  if (hash === `#${DAILY_NEW_CARDS_ID}`) return 'daily-new-cards';
  return hash === RECOVERY_EMAIL_HASH ? 'recovery-email' : null;
}

export function AccountPage() {
  const gateway = useAccountGateway();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const queryClient = useQueryClient();
  const profile = useOutletContext<AccountProfile>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [openItem, setOpenItem] = useState(() => itemNamedBy(hash));
  const confirming = openItem === 'sign-out';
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

  // A request reports its result inside its own question, so nothing else opens until it finishes.
  function show(item: AccountItem | null) {
    if (busy) return;
    setError('');
    setOpenItem(item);
  }

  function settingRow(item: AccountItem) {
    const open = openItem === item;
    return { open, unavailable: busy, onPress: () => show(open ? null : item) };
  }

  function closeConfirmation() {
    if (busy) return;
    returnFocus.current = true;
    setOpenItem(null);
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
      forgetResetCodeRequest();
      await navigate(SIGN_IN_PATH, { replace: true });
    } catch {
      setError('We could not confirm sign-out. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <WorkspacePage title="Your account" className="settings-page" steadyHeight>
      <div className="account-settings-group screen-enter @container rounded-card pearl-card">
        <div className="flex flex-wrap items-center gap-3 p-4 sm:p-5">
          <div className="flex min-w-[min(100%,9rem)] flex-auto flex-wrap items-center gap-3">
            <span className="grid size-13 shrink-0 place-items-center rounded-inset bg-accent-soft text-accent">
              <UserRound aria-hidden="true" className="size-6" />
            </span>
            <dl className="min-w-0 flex-1 basis-20">
              <dt className="text-label text-muted">Username</dt>
              <dd className="text-section font-bold tracking-tight wrap-anywhere">{profile.username}</dd>
            </dl>
          </div>
          {!confirming && (
            <button
              type="button"
              className={`${textButton} -me-2 ms-auto aria-disabled:text-muted ${signOutScrollMargin}`}
              ref={trigger}
              aria-disabled={busy}
              onClick={() => show('sign-out')}
            >
              <LogOut aria-hidden="true" className="size-4 shrink-0" />
              Sign out
            </button>
          )}
        </div>
        {confirming && (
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
            <InlineConfirmationActions className="mt-4 @min-[34rem]:ms-auto @min-[34rem]:max-w-80">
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
        )}
      </div>
      <div className="account-settings-group screen-enter @container mt-3 rounded-card pearl-card">
        <DailyNewCardSettings key={profile.username} username={profile.username} {...settingRow('daily-new-cards')} />
        <AppearanceSetting {...settingRow('appearance')} />
        <InstallRevue
          open={openItem === 'install'}
          unavailable={busy}
          onOpenChange={(open) => show(open ? 'install' : null)}
        />
      </div>
      <div className="account-settings-group screen-enter @container mt-3 rounded-card pearl-card">
        <PasswordSetting
          key={profile.username}
          username={profile.username}
          busy={busy}
          onBusyChange={setBusy}
          onClose={() => setOpenItem(null)}
          {...settingRow('password')}
        />
        <RecoveryEmailSetting
          key={`email-${profile.username}`}
          username={profile.username}
          busy={busy}
          onBusyChange={setBusy}
          onClose={() => setOpenItem(null)}
          {...settingRow('recovery-email')}
        />
      </div>
      <DeleteAccount
        key={`delete-${profile.username}`}
        username={profile.username}
        open={openItem === 'delete'}
        busy={busy}
        onBusyChange={setBusy}
        onOpen={() => show('delete')}
        onClose={() => setOpenItem(null)}
      />
    </WorkspacePage>
  );
}
