import { useId, useLayoutEffect, useRef } from 'react';
import { confirmationChoiceButton, indigoGlassButton, keepChoiceButton } from '../../../shared/ui/buttonStyles';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import type { CodeLimit, CodeNotSent, RecoveryEmail } from '../application/account';
import { useAccountGateway } from './AccountProvider';
import { EmailAddressInput } from './EmailAddressInput';
import { RevuePasswordInput } from './RevuePasswordField';
import { useSendCode } from './useSendCode';
import { useVisibleActions } from './useVisibleActions';

type SignupEmailFormProps = {
  username: string;
  email: RecoveryEmail;
  addressToCorrect?: string;
  previousNotConfirmed?: boolean;
  takesFocus: boolean;
  asksPassword: boolean;
  onPasswordRequired: () => void;
  pathAfterSignIn: string;
  className: string;
  onSkip: () => void;
  onSent: (address: string) => void;
  onAlreadyWaiting: (address: string, limit: CodeLimit | null) => void;
  onNoFirstCode: (refusal: CodeNotSent) => void;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
};

export function SignupEmailForm({
  username,
  email,
  addressToCorrect = '',
  previousNotConfirmed = false,
  takesFocus,
  asksPassword,
  onPasswordRequired,
  pathAfterSignIn,
  className,
  onSkip,
  onSent,
  onAlreadyWaiting,
  onNoFirstCode,
  busy,
  onBusyChange,
}: Readonly<SignupEmailFormProps>) {
  const gateway = useAccountGateway();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const code = useSendCode({
    email,
    firstAddress: addressToCorrect,
    previousNotConfirmed,
    asksPassword,
    pathAfterSignIn,
    busy,
    onBusyChange,
    onSent,
    onAlreadyWaiting,
    onPasswordRequired,
    onNoFirstCode,
  });
  const { addressField, passwordField, problem } = code;
  const form = useRef<HTMLFormElement>(null);
  const skip = useRef<HTMLButtonElement>(null);
  const addressId = useId();
  const addressNoteId = useId();
  const passwordNoteId = useId();
  const addressRefused = problem?.outcome === 'address-refused';
  const wrongPassword = problem?.outcome === 'wrong-password';
  const passwordRefused = wrongPassword || (asksPassword && problem?.outcome === 'rate-limited');
  useTouchFieldVisibility(form);
  useVisibleActions(skip, problem);

  useLayoutEffect(() => {
    if (takesFocus) addressField.current?.focus({ preventScroll: true });
  }, [takesFocus, addressField]);

  return (
    <form
      ref={form}
      aria-busy={busy}
      onInput={firstInput}
      onSubmit={(event) => void code.submit(event)}
      className={className}
    >
      <FieldLayout htmlFor={addressId} label="Email address">
        <EmailAddressInput
          ref={addressField}
          id={addressId}
          readOnly={busy}
          value={code.typedAddress}
          onFocus={firstInput}
          className="aria-invalid:border-destructive"
          onChange={(event) => code.changeAddress(event.target.value)}
          aria-invalid={addressRefused || undefined}
          aria-describedby={addressNoteId}
        />
        {addressRefused ? (
          <ProblemMessage id={addressNoteId} className="mt-3">
            {code.problemText}
          </ProblemMessage>
        ) : (
          <FieldHint id={addressNoteId} className="mt-1">
            We only email you about this account.
          </FieldHint>
        )}
      </FieldLayout>
      {asksPassword && (
        <RevuePasswordInput
          ref={passwordField}
          username={username}
          password={code.password}
          readOnly={busy}
          isWrong={wrongPassword}
          describedBy={passwordNoteId}
          onPasswordChange={code.changePassword}
        >
          {passwordRefused ? (
            <ProblemMessage id={passwordNoteId} className="mt-3">
              {code.problemText}
            </ProblemMessage>
          ) : (
            <FieldHint id={passwordNoteId} className="mt-1">
              We ask again after 10 minutes.
            </FieldHint>
          )}
        </RevuePasswordInput>
      )}
      {!addressRefused && !passwordRefused && code.problemText && <ProblemMessage>{code.problemText}</ProblemMessage>}
      <InlineConfirmationActions endAligned>
        <FocusKeepingButton ref={skip} className={keepChoiceButton} unavailable={busy} onClick={onSkip}>
          Skip
        </FocusKeepingButton>
        <FocusKeepingButton
          type="submit"
          data-kept-with-field
          className={`${indigoGlassButton} ${confirmationChoiceButton}`}
          unavailable={busy || code.waiting}
        >
          {busy ? 'Sending…' : 'Send code'}
        </FocusKeepingButton>
      </InlineConfirmationActions>
    </form>
  );
}
