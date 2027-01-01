import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Copy, LogOut, Moon, UserRound } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { useLocation, useNavigate, useOutletContext } from 'react-router';
import type { AccountProfile } from '../application/account';
import { studySettingsQuery } from '../application/studySettingsQuery';
import { AccountGroup, accountCard, accountGroupGap } from './AccountGroup';
import { DailyNewCardSettings } from './DailyNewCardSettings';
import { DeleteAccount } from './DeleteAccount';
import { InstallRevue, useInstallSetup } from './InstallRevue';
import { PasswordSetting } from './PasswordSetting';
import { Preference } from './Preference';
import { RecoveryEmailSetting } from './RecoveryEmailSetting';
import { useAccountGateway } from './AccountProvider';
import { useRecoveryEmailEntry } from './useRecoveryEmailEntry';
import { forgetResetCodeRequest } from './resetCodeRequest';
import {
  destructiveGlassOutlineButton,
  pairedButton,
  neutralGlassOutlineButton,
  textButton,
} from '../../../shared/ui/buttonStyles';
import { forgetPasteDraft } from '../../../shared/navigation/learnerBrowserData';
import { saveSignedInHint } from '../../../shared/navigation/signedInHint';
import { DAILY_NEW_CARDS_ID, RECOVERY_EMAIL_HASH, SIGN_IN_PATH } from '../../../shared/navigation/paths';
import { AppearanceChoice } from '../../../shared/ui/AppearanceChoice';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import { useFitsWidth } from '../../../shared/ui/useFitsWidth';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { SteadyHeight } from '../../../shared/ui/SteadyHeight';

const signOutScrollMargin = 'scroll-mb-24 sm:scroll-mb-4';
const confirmationButton = `${signOutScrollMargin} ${pairedButton}`;

const ROWS_MIN_WIDTH_REM = 34;
const pageGroups = 'grid grid-cols-[minmax(0,1fr)] gap-4 @min-[34rem]/account:gap-5';

type AccountItem = 'install' | 'password' | 'recovery-email' | 'sign-out' | 'delete';

export function AccountPage() {
  const gateway = useAccountGateway();
  const navigate = useNavigate();
  const { hash } = useLocation();
  const queryClient = useQueryClient();
  const profile = useOutletContext<AccountProfile>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [openItem, setOpenItem] = useState<AccountItem | null>(hash === RECOVERY_EMAIL_HASH ? 'recovery-email' : null);
  const studySettings = useQuery(studySettingsQuery(gateway, profile.username));
  const recoveryEmail = useRecoveryEmailEntry(profile.username, openItem === 'recovery-email');
  const [frame, asRows] = useFitsWidth(ROWS_MIN_WIDTH_REM);
  const installSetup = useInstallSetup();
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
      saveSignedInHint(false);
      queryClient.clear();
      forgetResetCodeRequest();
      forgetPasteDraft(profile.username);
      await navigate(SIGN_IN_PATH, { replace: true });
    } catch {
      setError('We could not confirm sign-out. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const recoveryEmailSetting = (
    <RecoveryEmailSetting
      username={profile.username}
      entry={recoveryEmail}
      busy={busy}
      onBusyChange={setBusy}
      onClose={() => setOpenItem(null)}
      {...settingRow('recovery-email')}
    />
  );
  const install = (
    <InstallRevue
      setup={installSetup}
      inCard={asRows}
      open={openItem === 'install'}
      unavailable={busy}
      onOpenChange={(open) => show(open ? 'install' : null)}
    />
  );

  return (
    <SteadyHeight>
      <h2 className="sr-only">Your account</h2>
      <div ref={frame} className="@container/account">
        <div className={pageGroups}>
          <div className={`screen-enter ${accountCard}`}>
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
            {recoveryEmail.place === 'notice' && recoveryEmailSetting}
          </div>
          {recoveryEmail.place === 'unknown' ? (
            <WhenSlow>
              <LoadingStatus>Loading your settings…</LoadingStatus>
            </WhenSlow>
          ) : (
            <>
              <div className={asRows ? accountGroupGap : pageGroups}>
                {asRows && <h2 className="px-1 text-body font-bold">Preferences</h2>}
                <div className={asRows ? accountCard : pageGroups}>
                  <Preference
                    icon={Copy}
                    title="Daily new cards"
                    titleId={DAILY_NEW_CARDS_ID}
                    note="For all your decks and reviewers."
                    noteId="daily-new-cards-scope"
                    asRow={asRows}
                  >
                    <DailyNewCardSettings
                      username={profile.username}
                      settings={studySettings}
                      describedBy="daily-new-cards-scope"
                    />
                  </Preference>
                  <Preference
                    icon={Moon}
                    title="Appearance"
                    titleId="appearance-label"
                    note="Saved on this device only."
                    noteId="appearance-hint"
                    asRow={asRows}
                  >
                    <AppearanceChoice layout="pictures" labelledBy="appearance-label" describedBy="appearance-hint" />
                  </Preference>
                  {asRows && install}
                </div>
              </div>
              <AccountGroup title="Signing in">
                <PasswordSetting
                  username={profile.username}
                  busy={busy}
                  onBusyChange={setBusy}
                  onClose={() => setOpenItem(null)}
                  {...settingRow('password')}
                />
                {recoveryEmail.place === 'row' && recoveryEmailSetting}
              </AccountGroup>
              {!asRows && install}
              <DeleteAccount
                username={profile.username}
                open={openItem === 'delete'}
                busy={busy}
                onBusyChange={setBusy}
                onOpen={() => show('delete')}
                onClose={() => setOpenItem(null)}
              />
            </>
          )}
        </div>
      </div>
    </SteadyHeight>
  );
}
