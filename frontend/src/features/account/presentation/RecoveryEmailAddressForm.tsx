import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react';
import { ACCOUNT_PATH } from '../../../shared/navigation/paths';
import { useSessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { confirmationChoiceButton, indigoGlassButton, keepChoiceButton } from '../../../shared/ui/buttonStyles';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import type { CodeLimit, RecoveryEmail } from '../application/account';
import { usableEmailAddress } from '../application/emailAddress';
import { sendCodeTo } from '../application/recoveryEmail';
import { useAccountGateway } from './AccountProvider';
import { ForgottenPassword, passwordProblemText, type PasswordFormProblem } from './passwordProblems';
import { CountedWait, EMAIL_IS_OFF, nextCodeTime, NOTHING_DONE } from './recoveryEmailProblems';
import { RevuePasswordField } from './RevuePasswordField';
import { settingActions, settingControls, settingForm } from './settingLayout';
import { useRetryWait } from './useRetryWait';
import { useVisibleActions } from './useVisibleActions';

type SendProblem =
  | { outcome: 'address-refused'; reason: string }
  | { outcome: 'previous-not-confirmed' | 'email-off' | PasswordFormProblem }
  | CodeLimit;

function problemText(problem: SendProblem, waitLabel: string | undefined) {
  switch (problem.outcome) {
    case 'address-refused':
      return problem.reason;
    case 'previous-not-confirmed':
      return 'That email wasn’t confirmed. Enter it again.';
    case 'email-off':
      return EMAIL_IS_OFF;
    case 'code-pause':
      if (!waitLabel) return 'You can send a code now.';
      return (
        <>
          We just sent a code to this address. You can send another <CountedWait>{waitLabel}</CountedWait>.
        </>
      );
    case 'no-more-codes':
      if (!waitLabel) return 'You can send a code now.';
      return `We can’t send a code until ${nextCodeTime(problem.retryDeadline)}.`;
    default:
      return passwordProblemText(problem.outcome, { waitLabel, nothingDone: NOTHING_DONE });
  }
}

type RecoveryEmailAddressFormProps = {
  username: string;
  email: RecoveryEmail;
  addressToCorrect?: string;
  previousNotConfirmed?: boolean;
  /** Opened by a button that is now gone, so focus moves to the address. */
  takesFocus: boolean;
  backLabel: 'Back' | 'Cancel';
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onBack: () => void;
  onSent: (address: string) => void;
  onAlreadyWaiting: (address: string, limit: CodeLimit | null) => void;
};

export function RecoveryEmailAddressForm({
  username,
  email,
  addressToCorrect = '',
  previousNotConfirmed = false,
  takesFocus,
  backLabel,
  busy,
  onBusyChange,
  onBack,
  onSent,
  onAlreadyWaiting,
}: Readonly<RecoveryEmailAddressFormProps>) {
  const gateway = useAccountGateway();
  const signInAgain = useSessionExpiredRedirect();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const [typedAddress, setTypedAddress] = useState(addressToCorrect);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<SendProblem | null>(
    previousNotConfirmed ? { outcome: 'previous-not-confirmed' } : null,
  );
  const { waitLabel, startWait } = useRetryWait();
  const form = useRef<HTMLFormElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const addressField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const addressId = useId();
  const problemId = useId();
  const addressRefused = problem?.outcome === 'address-refused';
  const wrongPassword = problem?.outcome === 'wrong-password';
  const changing = email.verified !== null;
  useTouchFieldVisibility(form);
  useVisibleActions(back, problem);

  useLayoutEffect(() => {
    if (takesFocus) addressField.current?.focus({ preventScroll: true });
  }, [takesFocus]);

  useEffect(() => {
    if (problem?.outcome === 'address-refused') addressField.current?.focus({ preventScroll: true });
    else if (problem?.outcome === 'wrong-password') passwordField.current?.focus({ preventScroll: true });
  }, [problem]);

  function goBackOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!busy) onBack();
  }

  function changeAddress(typed: string) {
    setTypedAddress(typed);
    // Both limits on codes can belong to the address, so a corrected one may be sent at once.
    if (problem?.outcome === 'code-pause' || problem?.outcome === 'no-more-codes') {
      startWait(null);
      setProblem(null);
    }
  }

  function refuseAddress(reason: string) {
    setProblem({ outcome: 'address-refused', reason });
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || waitLabel) return;
    const address = usableEmailAddress(typedAddress);
    if (address === undefined) {
      refuseAddress('Check the email address.');
      return;
    }
    if (address === email.verified) {
      refuseAddress('That’s already your recovery email.');
      return;
    }
    onBusyChange(true);
    setProblem(null);
    const result = await sendCodeTo(gateway, address, password);
    onBusyChange(false);
    switch (result.outcome) {
      case 'sent':
        onSent(address);
        return;
      case 'already-waiting':
        onAlreadyWaiting(address, result.limit);
        return;
      case 'signed-out':
        signInAgain(ACCOUNT_PATH);
        return;
      case 'address-refused':
        refuseAddress(result.reason);
        return;
      case 'code-pause':
      case 'no-more-codes':
        startWait(result.retryDeadline);
        setProblem(result);
        return;
      case 'rate-limited':
        startWait(result.retryDeadline);
        break;
      case 'wrong-password':
        setPassword('');
        break;
    }
    setProblem({ outcome: result.outcome });
  }

  const message = problem && (
    <ProblemMessage id={problemId} className={addressRefused || wrongPassword ? '-mt-1' : ''}>
      {problemText(problem, waitLabel)}
    </ProblemMessage>
  );

  return (
    <form
      ref={form}
      aria-busy={busy}
      onFocus={firstInput}
      onInput={firstInput}
      onSubmit={(event) => void submit(event)}
      className={settingForm}
    >
      <p className="text-label text-pretty text-muted">
        {changing ? 'Your current email stays until you confirm the new one.' : 'We only email you about this account.'}
      </p>
      <div className={settingControls}>
        <FieldLayout htmlFor={addressId} label={changing ? 'New email address' : 'Email address'}>
          <input
            ref={addressField}
            id={addressId}
            name="email"
            // Not type="email", because the browser's own message would replace ours for a mistyped address.
            type="text"
            inputMode="email"
            autoComplete="email"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            required
            readOnly={busy}
            value={typedAddress}
            onChange={(event) => changeAddress(event.target.value)}
            onKeyDown={goBackOnEscape}
            aria-invalid={addressRefused || undefined}
            aria-describedby={addressRefused ? problemId : undefined}
            className="text-entry-field mt-2 block"
          />
        </FieldLayout>
        {addressRefused && message}
        <RevuePasswordField
          ref={passwordField}
          username={username}
          password={password}
          readOnly={busy}
          wrongPasswordMessage={wrongPassword && message}
          problemId={problemId}
          onPasswordChange={setPassword}
          onKeyDown={goBackOnEscape}
        />
        {!addressRefused && !wrongPassword && message}
        {problem?.outcome === 'rate-limited' && <ForgottenPassword username={username} className="-my-3" />}
        <InlineConfirmationActions className={settingActions} endAligned>
          <FocusKeepingButton
            ref={back}
            className={keepChoiceButton}
            unavailable={busy}
            onClick={onBack}
            onKeyDown={goBackOnEscape}
          >
            {backLabel}
          </FocusKeepingButton>
          <FocusKeepingButton
            type="submit"
            data-kept-with-field
            className={`${indigoGlassButton} ${confirmationChoiceButton}`}
            unavailable={busy || waitLabel !== undefined}
            onKeyDown={goBackOnEscape}
          >
            {busy ? 'Sending…' : 'Send code'}
          </FocusKeepingButton>
        </InlineConfirmationActions>
      </div>
    </form>
  );
}
