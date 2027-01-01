import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import { forgetLearnerBrowserData } from '../../../shared/navigation/learnerBrowserData';
import { createdAccountState, routeState, type RouteState } from '../../../shared/navigation/routeState';
import { KeyRound } from 'lucide-react';
import { useEffect, useRef, useState, type RefObject, type SubmitEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import {
  AccountDeletionPendingError,
  AccountRateLimitedError,
  RequestUnconfirmedError,
  SignupInviteRequiredError,
  SignupPausedError,
  type NetworkLimit,
} from '../application/account';
import { SignupCheckMissingError } from '../application/signupCheck';
import { safeAccountReturnPath } from '../../../shared/navigation/accountReturnPath';
import { useAccountGateway } from './AccountProvider';
import { DeckToSaveNote } from './DeckToSaveNote';
import { NetworkLimitText, NetworkWait } from './NetworkLimitText';
import { PasswordInput } from './PasswordInput';
import { SignInInstead } from './SignInInstead';
import { SignupNotes } from './SignupNotes';
import type { SignupRefusal } from './SignupPausedPage';
import { forgetResetCodeRequest } from './resetCodeRequest';
import { hasUnconfirmedPasswordChange, noteUnconfirmedPasswordChange } from './unconfirmedPasswordChange';
import { useOpenWorkspace } from './useOpenWorkspace';
import { useRetryWait } from './useRetryWait';
import type { SignupCheck } from './useSignupCheck';
import { PolicyLinks } from '../../../shared/ui/PolicyLinks';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { FormLayout } from '../../../shared/ui/FormLayout';
import { MessageScreen } from '../../../shared/ui/MessageScreen';
import {
  indigoGlassButton,
  pairedButton,
  secondaryButton,
  textLink,
  textLinkTarget,
} from '../../../shared/ui/buttonStyles';
import {
  ACCOUNT_DELETION_PATH,
  FORGOT_PASSWORD_PATH,
  JOIN_PATH,
  SIGNUP_EMAIL_PATH,
  TODAY_PATH,
  pathWithReturnTo,
  signInPath,
} from '../../../shared/navigation/paths';

const FORM_ID = 'account-form';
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

type SignInLimitTextProps = { passwordResetHelps: boolean; waitLabel: string };

function SignInLimitText({ passwordResetHelps, waitLabel }: Readonly<SignInLimitTextProps>) {
  const wait = <NetworkWait waitLabel={waitLabel} punctuation="." />;
  if (passwordResetHelps) return <>Too many wrong passwords. Reset your password by email, or wait {wait}</>;
  return <>Too many wrong tries from your network. Wait {wait} Your entries are still here.</>;
}

type RetryTextProps = { error: AccountRateLimitedError; register: boolean; waitLabel: string | undefined };

function RetryText({ error: { networkLimit }, register, waitLabel }: Readonly<RetryTextProps>) {
  const waiting = waitLabel !== undefined;
  if (!networkLimit) return retryMessage(register, waiting);
  if (!register && waiting) {
    return <SignInLimitText passwordResetHelps={networkLimit.passwordResetHelps === true} waitLabel={waitLabel} />;
  }
  const isDayLimit = networkLimit.outcome === 'network-day-limit';
  const reason = isDayLimit ? 'Many accounts were made from your network today.' : 'Too many tries from your network.';
  return (
    <>
      <NetworkLimitText limit={networkLimit} waitLabel={waitLabel} reason={reason} />
      {!(isDayLimit && waiting) && ' Your entries are still here.'}
    </>
  );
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

/** A form that was never sent can't have created an account, so its password can stay. */
function passwordAfterError(error: unknown, typed: string) {
  return error instanceof SignupCheckMissingError ? typed : '';
}

function resetEndsTheWait(networkLimit: NetworkLimit | null, waitLabel: string | undefined) {
  return networkLimit?.passwordResetHelps === true && waitLabel !== undefined;
}

function useFocusAfterResetOffer(submitRef: RefObject<HTMLButtonElement | null>, offersReset: boolean) {
  useEffect(() => {
    if (!offersReset) return;
    const submitButton = submitRef.current;
    return () => {
      const focusWasLost = document.activeElement === document.body;
      if (focusWasLost) submitButton?.focus({ preventScroll: true });
    };
  }, [submitRef, offersReset]);
}

type AccountFormProps = Readonly<{
  register?: boolean;
  signupCheck?: SignupCheck;
  onSignupPaused?: (refusal: SignupRefusal) => void;
}>;

export function AccountForm({ register = false, signupCheck, onSignupPaused }: AccountFormProps) {
  const gateway = useAccountGateway();
  const checking = usePublicSession() === 'checking';
  const firstInput = useFirstInput(signupCheck?.start ?? gateway.prepareWrite);
  const navigate = useNavigate();
  const openWorkspace = useOpenWorkspace();
  const [search] = useSearchParams();
  const returnPath = safeAccountReturnPath(search.get('returnTo'));
  const signInLink = signInPath(returnPath);
  const stateOfThisPage = routeState(useLocation());
  const [username, setUsername] = useState(stateOfThisPage.accountName ?? '');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | AccountRateLimitedError>('');
  const { waitLabel, startWait } = useRetryWait();
  const mayHaveAccount = useRef(false);
  const errorRef = useRef<HTMLParagraphElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);
  const actionsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!error) return;
    // The page scrolls smoothly, and the scroll that focus() can start would cancel an unfinished one.
    actionsRef.current?.scrollIntoView?.({ block: 'nearest', behavior: 'instant' });
    errorRef.current?.focus();
  }, [error]);

  const rateLimited = error instanceof AccountRateLimitedError;
  const networkLimit = rateLimited ? error.networkLimit : null;
  const requiredWait = networkLimit ? undefined : waitLabel;
  const idleAction = register ? 'Create account' : 'Sign in';
  const readyAction = rateLimited ? 'Try again' : idleAction;
  const actionLabel = submitButtonLabel(readyAction, { busy, checking, waitLabel: requiredWait });
  const submitDisabled = busy || checking || requiredWait !== undefined;

  function createAccount() {
    const request = (signupCheckToken?: string) => gateway.register({ username, password, signupCheckToken });
    return signupCheck ? signupCheck.send(submitRef.current, request) : request();
  }

  async function openPageFor(failure: unknown): Promise<boolean> {
    if (register && failure instanceof SignupInviteRequiredError) {
      await navigate(pathWithReturnTo(JOIN_PATH, returnPath), { replace: true });
      return true;
    }
    if (failure instanceof SignupPausedError) {
      onSignupPaused?.(mayHaveAccount.current ? 'may-exist' : 'not-created');
      return true;
    }
    if (failure instanceof AccountDeletionPendingError) {
      // An older server doesn't name the account. It takes only usernames, and ignores their case and outer spaces.
      const deletionUsername = failure.username ?? username.trim().toLowerCase();
      forgetLearnerBrowserData(deletionUsername);
      forgetResetCodeRequest();
      const state: RouteState = { deletionUsername };
      await navigate(ACCOUNT_DELETION_PATH, { replace: true, state });
      return true;
    }
    return false;
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitDisabled) return;
    setBusy(true);
    setError('');
    startWait(null);
    try {
      const profile = register ? await createAccount() : await gateway.signIn(username, password);
      if (!profile) return;
      forgetResetCodeRequest();
      setPassword('');
      if (register) {
        const emailQuestion = pathWithReturnTo(SIGNUP_EMAIL_PATH, returnPath);
        await openWorkspace(profile.username, emailQuestion, createdAccountState(profile.username));
      } else {
        await openWorkspace(profile.username, returnPath ?? TODAY_PATH);
      }
    } catch (error_) {
      if (await openPageFor(error_)) return;
      if (error_ instanceof RequestUnconfirmedError) mayHaveAccount.current = true;
      if (error_ instanceof AccountRateLimitedError) {
        setError(error_);
        startWait(error_.retryDeadline);
        return;
      }
      setPassword((typed) => passwordAfterError(error_, typed));
      setError(error_ instanceof Error ? error_.message : unconfirmedSubmit(register));
    } finally {
      setBusy(false);
    }
  }

  const offersReset = resetEndsTheWait(networkLimit, waitLabel);
  useFocusAfterResetOffer(submitRef, offersReset);
  const typedName: RouteState = { accountName: username.trim() };
  const resetLink = {
    to: pathWithReturnTo(FORGOT_PASSWORD_PATH, returnPath),
    state: typedName,
    onClick: () => void navigate(signInLink, { replace: true, state: { ...stateOfThisPage, ...typedName } }),
  };
  const passwordId = register ? 'new-password' : 'current-password';
  const warning = error && (
    <ProblemMessage id="account-error" ref={errorRef} tabIndex={-1} className="rounded-inset focus-visible:focus-ring">
      {rateLimited ? <RetryText error={error} register={register} waitLabel={waitLabel} /> : error}
    </ProblemMessage>
  );

  return (
    <FormLayout top={<HomeLink />} footer={<PolicyLinks newTab={register} showPrivacy={!register} />}>
      <h1 className="public-page-title text-balance">{register ? 'Create your account' : 'Welcome back'}</h1>
      <DeckToSaveNote returnTo={returnPath} />
      <form
        // A password manager can submit right after its first input, and the token request also wakes a paused database.
        onFocus={firstInput}
        onInput={() => {
          firstInput();
          signupCheck?.edited();
        }}
        id={FORM_ID}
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
            autoCorrect="off"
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
              3–32 letters, numbers, _ or -
            </FieldHint>
          )}
        </FieldLayout>
        <FieldLayout htmlFor={passwordId} label="Password">
          <PasswordInput
            id={passwordId}
            name="password"
            showsTyping={register}
            required
            minLength={register ? SHORTEST_NEW_PASSWORD : SHORTEST_EXISTING_PASSWORD}
            autoComplete={register ? 'new-password' : 'current-password'}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-describedby={register ? 'password-help' : undefined}
          />
          {register && (
            <FieldHint as="span" id="password-help" className="mt-1 block">
              8–64 characters
            </FieldHint>
          )}
        </FieldLayout>
        {warning}
        <div ref={actionsRef} className="flex flex-wrap gap-3">
          <button
            ref={submitRef}
            className={offersReset ? `${secondaryButton} ${pairedButton}` : `${indigoGlassButton} w-full`}
            type="submit"
            disabled={submitDisabled}
          >
            {actionLabel}
          </button>
          {offersReset && (
            <Link {...resetLink} className={`${indigoGlassButton} ${pairedButton}`}>
              Reset password
            </Link>
          )}
        </div>
      </form>
      {register && (
        <>
          <SignInInstead returnTo={returnPath} />
          <SignupNotes />
        </>
      )}
      {!register && !offersReset && (
        <div className="mt-3 flex justify-center border-t border-line text-center text-label text-muted">
          <Link {...resetLink} className={`${textLink} ${textLinkTarget}`}>
            Forgot password?
          </Link>
        </div>
      )}
      {signupCheck?.renderSheet({ busy, formId: FORM_ID })}
    </FormLayout>
  );
}
