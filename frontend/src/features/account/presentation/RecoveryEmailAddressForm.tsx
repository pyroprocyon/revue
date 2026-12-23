import { useId, useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { ACCOUNT_PATH } from '../../../shared/navigation/paths';
import { confirmationChoiceButton, indigoGlassButton, keepChoiceButton } from '../../../shared/ui/buttonStyles';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import type { CodeLimit, RecoveryEmail } from '../application/account';
import { useAccountGateway } from './AccountProvider';
import { EmailAddressInput } from './EmailAddressInput';
import { ForgottenPassword } from './passwordProblems';
import { RevuePasswordField } from './RevuePasswordField';
import { settingActions, settingControls, settingForm } from './settingLayout';
import { useSendCode } from './useSendCode';
import { useVisibleActions } from './useVisibleActions';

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
  const firstInput = useFirstInput(gateway.prepareWrite);
  const code = useSendCode({
    email,
    firstAddress: addressToCorrect,
    previousNotConfirmed,
    asksPassword: true,
    pathAfterSignIn: ACCOUNT_PATH,
    busy,
    onBusyChange,
    onSent,
    onAlreadyWaiting,
  });
  const { addressField, passwordField, problem } = code;
  const form = useRef<HTMLFormElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const addressId = useId();
  const problemId = useId();
  const addressRefused = problem?.outcome === 'address-refused';
  const wrongPassword = problem?.outcome === 'wrong-password';
  const changing = email.verified !== null;
  useTouchFieldVisibility(form);
  useVisibleActions(back, problem);

  useLayoutEffect(() => {
    if (takesFocus) addressField.current?.focus({ preventScroll: true });
  }, [takesFocus, addressField]);

  function goBackOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!busy) onBack();
  }

  const message = code.problemText && (
    <ProblemMessage id={problemId} className={addressRefused || wrongPassword ? '-mt-1' : ''}>
      {code.problemText}
    </ProblemMessage>
  );

  return (
    <form
      ref={form}
      aria-busy={busy}
      onFocus={firstInput}
      onInput={firstInput}
      onSubmit={(event) => void code.submit(event)}
      className={settingForm}
    >
      <p className="text-label text-pretty text-muted">
        {changing ? 'Your current email stays until you confirm the new one.' : 'We only email you about this account.'}
      </p>
      <div className={settingControls}>
        <FieldLayout htmlFor={addressId} label={changing ? 'New email address' : 'Email address'}>
          <EmailAddressInput
            ref={addressField}
            id={addressId}
            readOnly={busy}
            value={code.typedAddress}
            onChange={(event) => code.changeAddress(event.target.value)}
            onKeyDown={goBackOnEscape}
            aria-invalid={addressRefused || undefined}
            aria-describedby={addressRefused ? problemId : undefined}
          />
        </FieldLayout>
        {addressRefused && message}
        <RevuePasswordField
          ref={passwordField}
          username={username}
          password={code.password}
          readOnly={busy}
          wrongPasswordMessage={wrongPassword && message}
          problemId={problemId}
          onPasswordChange={code.changePassword}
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
            unavailable={busy || code.waiting}
            onKeyDown={goBackOnEscape}
          >
            {busy ? 'Sending…' : 'Send code'}
          </FocusKeepingButton>
        </InlineConfirmationActions>
      </div>
    </form>
  );
}
