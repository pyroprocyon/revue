import { useEffect, useRef, useState, type SubmitEvent } from 'react';
import { useSessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { isNetworkLimit, type CodeNotSent, type RecoveryEmail, type SendLimit } from '../application/account';
import { usableEmailAddress } from '../application/emailAddress';
import { sendCodeTo } from '../application/recoveryEmail';
import { useAccountGateway } from './AccountProvider';
import { NetworkLimitText } from './NetworkLimitText';
import { passwordProblemText, type PasswordFormProblem } from './passwordProblems';
import {
  CODES_SENT_FROM_NETWORK,
  CountedWait,
  EMAIL_IS_OFF,
  nextCodeTime,
  NOTHING_DONE,
} from './recoveryEmailProblems';
import { useRetryWait } from './useRetryWait';

type SendProblem =
  | { outcome: 'address-refused'; reason: string }
  | { outcome: 'previous-not-confirmed' | 'password-required' | 'email-off' | PasswordFormProblem }
  | SendLimit;

function problemText(problem: SendProblem, waitLabel: string | undefined) {
  switch (problem.outcome) {
    case 'address-refused':
      return problem.reason;
    case 'previous-not-confirmed':
      return 'That email wasn’t confirmed. Enter it again.';
    case 'password-required':
      return null;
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
    case 'network-busy':
    case 'network-day-limit':
      return <NetworkLimitText limit={problem} waitLabel={waitLabel} reason={CODES_SENT_FROM_NETWORK} />;
    default:
      return passwordProblemText(problem.outcome, { waitLabel, nothingDone: NOTHING_DONE });
  }
}

type SendCodeOptions = {
  email: RecoveryEmail;
  firstAddress: string;
  previousNotConfirmed: boolean;
  asksPassword: boolean;
  pathAfterSignIn: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onSent: (address: string) => void;
  onAlreadyWaiting: (address: string, limit: SendLimit | null) => void;
  onPasswordRequired?: () => void;
  onNoFirstCode?: (refusal: CodeNotSent) => void;
};

export function useSendCode({
  email,
  firstAddress,
  previousNotConfirmed,
  asksPassword,
  pathAfterSignIn,
  busy,
  onBusyChange,
  onSent,
  onAlreadyWaiting,
  onPasswordRequired,
  onNoFirstCode,
}: SendCodeOptions) {
  const gateway = useAccountGateway();
  const signInAgain = useSessionExpiredRedirect();
  const [typedAddress, setTypedAddress] = useState(firstAddress);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<SendProblem | null>(
    previousNotConfirmed ? { outcome: 'previous-not-confirmed' } : null,
  );
  const { waitLabel, startWait } = useRetryWait();
  const waiting = waitLabel !== undefined && !(problem && isNetworkLimit(problem));
  const addressField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (problem?.outcome === 'address-refused') {
      addressField.current?.focus({ preventScroll: true });
    } else if (problem?.outcome === 'wrong-password' || problem?.outcome === 'password-required') {
      passwordField.current?.focus({ preventScroll: true });
    }
  }, [problem]);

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
    if (busy || waiting) return;
    startWait(null);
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
    const result = await sendCodeTo(gateway, address, asksPassword ? password : undefined);
    onBusyChange(false);
    const noCodeToday = result.outcome === 'email-off' || result.outcome === 'no-more-codes';
    if (noCodeToday && email.waiting === null && onNoFirstCode) {
      onNoFirstCode(result);
      return;
    }
    switch (result.outcome) {
      case 'sent':
        onSent(address);
        return;
      case 'already-waiting':
        onAlreadyWaiting(address, result.limit);
        return;
      case 'signed-out':
        signInAgain(pathAfterSignIn);
        return;
      case 'address-refused':
        refuseAddress(result.reason);
        return;
      case 'code-pause':
      case 'no-more-codes':
      case 'network-busy':
      case 'network-day-limit':
        startWait(result.retryDeadline);
        setProblem(result);
        return;
      case 'rate-limited':
        startWait(result.retryDeadline);
        break;
      case 'password-required':
        onPasswordRequired?.();
        break;
      case 'wrong-password':
        setPassword('');
        break;
    }
    setProblem({ outcome: result.outcome });
  }

  return {
    typedAddress,
    changeAddress,
    addressField,
    password,
    changePassword: setPassword,
    passwordField,
    problem,
    problemText: problem && problemText(problem, waitLabel),
    waiting,
    submit,
  };
}
