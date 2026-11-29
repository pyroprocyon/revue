import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useQueryClient } from '@tanstack/react-query';
import { deckKeys, libraryKeys, pendingLoginKey, reviewKeys } from '../../../shared/cache/queryKeys';
import { publicSessionKey, usePublicSession } from '../../../shared/navigation/publicSession';
import { saveSignedInHint } from '../../../shared/navigation/signedInHint';
import { CircleAlert, Eye, EyeOff } from 'lucide-react';
import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { AccountRateLimitedError, safeAccountReturnPath, type AccountRetryDeadline } from '../application/account';
import { useAccountGateway } from './AccountProvider';
import { forgetConfirmedProfile } from './confirmedProfile';
import { PolicyLinks } from '../../../shared/ui/PolicyLinks';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { FormLayout } from '../../../shared/ui/FormLayout';
import { indigoGlassButton, textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { TODAY_PATH, signInPath } from '../../../shared/navigation/paths';

const PASSWORD_MISMATCH = 'Passwords don’t match.';

const RETRY_UNITS = [
  { name: 'day', milliseconds: 86_400_000 },
  { name: 'hour', milliseconds: 3_600_000 },
  { name: 'minute', milliseconds: 60_000 },
];
const RETRY_SECOND = { name: 'second', milliseconds: 1000 };

const inputStyle = 'min-h-14 w-full rounded-control border border-field-edge bg-field px-4 text-body text-ink';

function waitUntil(deadline: AccountRetryDeadline | null) {
  if (deadline === null) return null;
  const remainingMs = Math.min(deadline.elapsed - performance.now(), deadline.wall - Date.now());
  if (remainingMs <= 0) return null;
  const unit = RETRY_UNITS.find(({ milliseconds }) => remainingMs > 2 * milliseconds) ?? RETRY_SECOND;
  const amount = Math.ceil(remainingMs / unit.milliseconds);
  return {
    deadline,
    label: `${amount}\u00a0${unit.name}${amount === 1 ? '' : 's'}`,
    updateAfterMs: Math.ceil(remainingMs - (amount - 1) * unit.milliseconds),
  };
}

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

export function AccountForm({ register = false }: Readonly<{ register?: boolean }>) {
  const gateway = useAccountGateway();
  const checking = usePublicSession() === 'checking';
  const firstInput = useFirstInput(gateway.prepareWrite);
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [search] = useSearchParams();
  const returnPath = safeAccountReturnPath(search.get('returnTo'));
  const signInLink = signInPath(returnPath);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | AccountRateLimitedError>('');
  const [retryWait, setRetryWait] = useState<ReturnType<typeof waitUntil>>(null);
  const retryDeadline = retryWait?.deadline ?? null;
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) errorRef.current?.focus();
  }, [error]);
  useEffect(() => {
    if (retryDeadline === null) return;
    let timer: number | undefined;
    const updateCountdown = () => {
      window.clearTimeout(timer);
      const wait = waitUntil(retryDeadline);
      setRetryWait(wait);
      if (wait) timer = window.setTimeout(updateCountdown, wait.updateAfterMs);
    };
    document.addEventListener('visibilitychange', updateCountdown);
    window.addEventListener('focus', updateCountdown);
    window.addEventListener('pageshow', updateCountdown);
    updateCountdown();
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('visibilitychange', updateCountdown);
      window.removeEventListener('focus', updateCountdown);
      window.removeEventListener('pageshow', updateCountdown);
    };
  }, [retryDeadline]);

  const rateLimited = error instanceof AccountRateLimitedError;
  const idleAction = register ? 'Create account' : 'Sign in';
  const readyAction = rateLimited ? 'Try again' : idleAction;
  const actionLabel = submitButtonLabel(readyAction, { busy, checking, waitLabel: retryWait?.label });
  const submitDisabled = busy || checking || retryWait !== null;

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
      setPassword('');
      setPasswordConfirmation('');
      await queryClient.cancelQueries({ queryKey: publicSessionKey, exact: true });
      queryClient.removeQueries({ queryKey: libraryKeys.all });
      queryClient.removeQueries({ queryKey: reviewKeys.all });
      queryClient.removeQueries({ queryKey: deckKeys.all });
      forgetConfirmedProfile(queryClient);
      queryClient.setQueryData(pendingLoginKey, profile.username);
      queryClient.setQueryData(publicSessionKey, true);
      // Leaving this page can skip the public layout's own update, so save the hint here too.
      saveSignedInHint(true);
      await navigate(returnPath ?? TODAY_PATH, { replace: true });
    } catch (error_) {
      if (error_ instanceof AccountRateLimitedError) {
        setError(error_);
        setRetryWait(waitUntil(error_.retryDeadline));
        return;
      }
      setPassword('');
      setPasswordConfirmation('');
      setError(error_ instanceof Error ? error_.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  function clearPasswordMismatch() {
    if (error === PASSWORD_MISMATCH) setError('');
  }

  const passwordId = register ? 'new-password' : 'current-password';
  const confirmationMismatch = error === PASSWORD_MISMATCH;

  return (
    <FormLayout
      top={
        <div className="mx-auto">
          <HomeLink />
        </div>
      }
      footer={<PolicyLinks newTab={register} showPrivacy={!register} showSupport={register} />}
    >
      <h1 className="text-title font-extrabold tracking-tight">{register ? 'Create your account' : 'Welcome back'}</h1>
      <form
        onInput={firstInput}
        id="account-form"
        onSubmit={(event) => void submit(event)}
        className={register ? 'mt-6 grid gap-4 sm:gap-5' : 'mt-4 grid gap-3.5'}
        aria-busy={busy}
      >
        <div>
          <label htmlFor="username" className="text-label font-semibold">
            Username
          </label>
          <input
            id="username"
            className={`${inputStyle} mt-2 block`}
            name="username"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            minLength={3}
            maxLength={32}
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            aria-describedby={register ? 'username-help' : undefined}
          />
          {register && (
            <span id="username-help" className="mt-1 block text-support text-muted">
              3–32 letters, numbers, underscores or hyphens.
            </span>
          )}
        </div>
        <div>
          <label htmlFor={passwordId} className="text-label font-semibold">
            Password
          </label>
          <div className="relative mt-2">
            <input
              id={passwordId}
              className={`${inputStyle} block pr-[56px]`}
              name="password"
              type={showPassword ? 'text' : 'password'}
              required
              minLength={6}
              autoComplete={register ? 'new-password' : 'current-password'}
              value={password}
              onChange={(event) => {
                setPassword(event.target.value);
                clearPasswordMismatch();
              }}
              aria-describedby={register ? 'password-help' : undefined}
            />
            <PasswordVisibilityToggle
              fieldId={passwordId}
              label="password"
              show={showPassword}
              onToggle={() => setShowPassword(!showPassword)}
            />
          </div>
          {register && (
            <span id="password-help" className="mt-1 block text-support text-muted">
              6–64 characters. Spaces are welcome.
            </span>
          )}
        </div>
        {register && (
          <div>
            <label htmlFor="confirm-password" className="text-label font-semibold">
              Confirm password
            </label>
            <div className="relative mt-2">
              <input
                id="confirm-password"
                className={`${inputStyle} block pr-[56px]`}
                name="passwordConfirmation"
                type={showConfirmation ? 'text' : 'password'}
                autoComplete="new-password"
                required
                minLength={6}
                value={passwordConfirmation}
                onChange={(event) => {
                  setPasswordConfirmation(event.target.value);
                  clearPasswordMismatch();
                }}
                aria-invalid={confirmationMismatch || undefined}
                aria-describedby={confirmationMismatch ? 'account-error' : undefined}
              />
              <PasswordVisibilityToggle
                fieldId="confirm-password"
                label="confirmation password"
                show={showConfirmation}
                onToggle={() => setShowConfirmation(!showConfirmation)}
              />
            </div>
          </div>
        )}
        {error && (
          <p
            id="account-error"
            ref={errorRef}
            tabIndex={-1}
            role="alert"
            className={`rounded-inset text-support focus-visible:outline-2 focus-visible:outline-accent ${
              register
                ? 'bg-highlight-soft p-4 text-ink'
                : 'flex items-start gap-2 bg-highlight-soft/55 px-3 py-2.5 text-highlight-strong outline-offset-2'
            }`}
          >
            {!register && <CircleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />}
            {rateLimited ? retryMessage(register, retryWait !== null) : error}
          </p>
        )}
        <button className={`${indigoGlassButton} w-full`} type="submit" disabled={submitDisabled}>
          {actionLabel}
        </button>
      </form>
      {register ? (
        <p className="mt-3 text-center text-support text-muted">
          Already have an account?{' '}
          <Link to={signInLink} className={`${textLink} ${textLinkTarget}`}>
            Sign in
          </Link>
        </p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center justify-center gap-x-1.5 border-t border-line text-center text-support text-muted">
          <span>Forgot your password?</span>
          <SupportLink className={textLinkTarget}>Contact support</SupportLink>
        </div>
      )}
    </FormLayout>
  );
}

function PasswordVisibilityToggle({
  fieldId,
  label,
  show,
  onToggle,
}: Readonly<{
  fieldId: string;
  label: string;
  show: boolean;
  onToggle: () => void;
}>) {
  const action = show ? 'Hide' : 'Show';
  const Icon = show ? EyeOff : Eye;
  return (
    <button
      type="button"
      aria-label={`${action} ${label}`}
      aria-controls={fieldId}
      onClick={onToggle}
      className="pressable absolute inset-y-0 right-0 inline-flex min-h-12 w-[48px] items-center justify-center rounded-control text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
    >
      <Icon aria-hidden="true" size={20} />
    </button>
  );
}
