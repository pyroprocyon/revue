import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import { forgetLearnerBrowserData } from '../../../shared/navigation/learnerBrowserData';
import { routeState, type RouteState } from '../../../shared/navigation/routeState';
import { KeyRound } from 'lucide-react';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  AccountDeletionPendingError,
  AccountRateLimitedError,
  SignupInviteRequiredError,
} from '../application/account';
import { safeAccountReturnPath } from '../../../shared/navigation/accountReturnPath';
import { useAccountGateway } from './AccountProvider';
import { PasswordInput } from './PasswordInput';
import { forgetResetCodeRequest } from './resetCodeRequest';
import { hasUnconfirmedPasswordChange, noteUnconfirmedPasswordChange } from './unconfirmedPasswordChange';
import { useOpenWorkspace } from './useOpenWorkspace';
import { useRetryWait } from './useRetryWait';
import { PolicyLinks } from '../../../shared/ui/PolicyLinks';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { FormLayout } from '../../../shared/ui/FormLayout';
import { MessageScreen } from '../../../shared/ui/MessageScreen';
import { indigoGlassButton, textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import {
  ACCOUNT_DELETION_PATH,
  FORGOT_PASSWORD_PATH,
  JOIN_PATH,
  TODAY_PATH,
  pathWithReturnTo,
  signInPath,
} from '../../../shared/navigation/paths';

const PASSWORD_MISMATCH = 'Passwords don’t match.';
const SHORTEST_NEW_PASSWORD = 8;
const SHORTEST_EXISTING_PASSWORD = 6;

function submitButtonLabel(
  readyAction: string,
  { busy, checking, waitLabel }: { busy: boolean; checking: boolean; waitLabel: string | undefined },
) {
  if (busy) return 'Please wait…';
  if (waitLabel) return `Try again in ${waitLabel}`;
  if (checking) return 'Checking your session…';
  return readyAction;
}

function retryMessage(register: boolean, waiting: boolean) {
  const action = register ? 'Signup' : 'Sign-in';
  return waiting ? `${action} is busy. Your entries are still here.` : `${action} was busy. You can try again now.`;
}

function unconfirmedSubmit(register: boolean) {
  return register
    ? 'We couldn’t confirm your new account. Try signing in with it.'
    : 'We couldn’t confirm your sign-in. Try again.';
}

export function SignInPage() {
  const [checkPassword, setCheckPassword] = useState(hasUnconfirmedPasswordChange);
  if (!checkPassword) return <AccountForm />;
  return (
    <MessageScreen
      icon={KeyRound}
      title="Sign in to check your password"
      action={
        <button
          type="button"
          className={indigoGlassButton}
          onClick={() => {
            noteUnconfirmedPasswordChange(false);
            setCheckPassword(false);
          }}
        >
          Sign in
        </button>
      }
    >
      The connection dropped before we got an answer. Try your new password first. If it doesn’t work, use your old one.
    </MessageScreen>
  );
}

export function AccountForm({ register = false }: Readonly<{ register?: boolean }>) {
  const gateway = useAccountGateway();
  const checking = usePublicSession() === 'checking';
  const firstInput = useFirstInput(gateway.prepareWrite);
  const navigate = useNavigate();
  const openWorkspace = useOpenWorkspace();
  const [search] = useSearchParams();
  const returnPath = safeAccountReturnPath(search.get('returnTo'));
  const signInLink = signInPath(returnPath);
  const stateOfThisPage = routeState(useLocation());
  const [username, setUsername] = useState(stateOfThisPage.accountName ?? '');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | AccountRateLimitedError>('');
  const { waitLabel, startWait } = useRetryWait();
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);

  const rateLimited = error instanceof AccountRateLimitedError;
  const idleAction = register ? 'Create account' : 'Sign in';
  const readyAction = rateLimited ? 'Try again' : idleAction;
  const actionLabel = submitButtonLabel(readyAction, { busy, checking, waitLabel });
  const submitDisabled = busy || checking || waitLabel !== undefined;

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitDisabled) return;
    if (register && password !== passwordConfirmation) {
      setError(PASSWORD_MISMATCH);
      return;
    }
    setBusy(true);
    setError('');
    try {
      const profile = register
        ? await gateway.register({ username, password })
        : await gateway.signIn(username, password);
      forgetResetCodeRequest();
      setPassword('');
      setPasswordConfirmation('');
      await openWorkspace(profile.username, returnPath ?? TODAY_PATH);
    } catch (error_) {
      if (register && error_ instanceof SignupInviteRequiredError) {
        await navigate(pathWithReturnTo(JOIN_PATH, returnPath), { replace: true });
        return;
      }
      if (error_ instanceof AccountDeletionPendingError) {
        // An older server doesn't name the account. It takes only usernames, and ignores their case and outer spaces.
        const deletionUsername = error_.username ?? username.trim().toLowerCase();
        forgetLearnerBrowserData(deletionUsername);
        forgetResetCodeRequest();
        const state: RouteState = { deletionUsername };
        await navigate(ACCOUNT_DELETION_PATH, { replace: true, state });
        return;
      }
      if (error_ instanceof AccountRateLimitedError) {
        setError(error_);
        startWait(error_.retryDeadline);
        return;
      }
      setPassword('');
      setPasswordConfirmation('');
      setError(error_ instanceof Error ? error_.message : unconfirmedSubmit(register));
    } finally {
      setBusy(false);
    }
  }

  function clearPasswordMismatch() {
    if (error === PASSWORD_MISMATCH) setError('');
  }

  const typedName: RouteState = { accountName: username.trim() };
  const passwordId = register ? 'new-password' : 'current-password';
  const confirmationMismatch = error === PASSWORD_MISMATCH;
  const warning = error && (
    <ProblemMessage id="account-error" ref={errorRef} tabIndex={-1} className="rounded-inset focus-visible:focus-ring">
      {rateLimited ? retryMessage(register, waitLabel !== undefined) : error}
    </ProblemMessage>
  );

  return (
    <FormLayout top={<HomeLink />} footer={<PolicyLinks newTab={register} showPrivacy={!register} />}>
      <h1 className="public-page-title text-balance">{register ? 'Create your account' : 'Welcome back'}</h1>
      <form
        // A password manager can submit right after its first input, and the token request also wakes a paused database.
        onFocus={firstInput}
        onInput={firstInput}
        id="account-form"
        onSubmit={(event) => void submit(event)}
        className="mt-(--public-page-gap) grid gap-4"
        aria-busy={busy}
      >
        <FieldLayout htmlFor="username" label={register ? 'Username' : 'Username or email'}>
          <input
            id="username"
            className="text-entry-field mt-2 block"
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            minLength={3}
            maxLength={register ? 32 : undefined}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            aria-describedby={register ? 'username-help' : undefined}
          />
          {register && (
            <FieldHint as="span" id="username-help" className="mt-1 block">
              3–32 letters, numbers, underscores or hyphens.
            </FieldHint>
          )}
        </FieldLayout>
        <FieldLayout htmlFor={passwordId} label="Password">
          <PasswordInput
            id={passwordId}
            name="password"
            required
            minLength={register ? SHORTEST_NEW_PASSWORD : SHORTEST_EXISTING_PASSWORD}
            autoComplete={register ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => {
              setPassword(event.target.value);
              clearPasswordMismatch();
            }}
            aria-describedby={register ? 'password-help' : undefined}
          />
          {register && (
            <FieldHint as="span" id="password-help" className="mt-1 block">
              8–64 characters. Spaces are welcome.
            </FieldHint>
          )}
        </FieldLayout>
        {register && (
          <FieldLayout htmlFor="confirm-password" label="Confirm password">
            <PasswordInput
              id="confirm-password"
              name="passwordConfirmation"
              toggleName="confirmation password"
              autoComplete="new-password"
              required
              minLength={SHORTEST_NEW_PASSWORD}
              value={passwordConfirmation}
              onChange={(event) => {
                setPasswordConfirmation(event.target.value);
                clearPasswordMismatch();
              }}
              aria-invalid={confirmationMismatch || undefined}
              aria-describedby={confirmationMismatch ? 'account-error' : undefined}
            />
            {confirmationMismatch && <div className="mt-3">{warning}</div>}
          </FieldLayout>
        )}
        {!confirmationMismatch && warning}
        <button className={`${indigoGlassButton} w-full`} type="submit" disabled={submitDisabled}>
          {actionLabel}
        </button>
      </form>
      {register ? (
        <p className="mt-3 text-center text-label text-muted">
          Already have an account?{' '}
          <Link to={signInLink} className={`${textLink} ${textLinkTarget}`}>
            Sign in
          </Link>
        </p>
      ) : (
        <div className="mt-3 flex justify-center border-t border-line text-center text-label text-muted">
          <Link
            to={pathWithReturnTo(FORGOT_PASSWORD_PATH, returnPath)}
            state={typedName}
            onClick={() => void navigate(signInLink, { replace: true, state: { ...stateOfThisPage, ...typedName } })}
            className={`${textLink} ${textLinkTarget}`}
          >
            Forgot password?
          </Link>
        </div>
      )}
    </FormLayout>
  );
}
