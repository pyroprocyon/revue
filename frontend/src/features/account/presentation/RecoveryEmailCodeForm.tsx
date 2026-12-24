import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
  type Ref,
  type SubmitEvent,
} from 'react';
import { useSessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import {
  confirmationChoiceButton,
  indigoGlassButton,
  keepChoiceButton,
  textButton,
} from '../../../shared/ui/buttonStyles';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import type { NetworkLimit, RecoveryEmail } from '../application/account';
import { cancelWaitingEmail, confirmAddress, sendNewCode } from '../application/recoveryEmail';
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
import { ResendCode } from './ResendCode';
import { settingActions, settingControls } from './settingLayout';
import type { NextCode } from './useNextCode';
import { useRetryWait } from './useRetryWait';
import { useVisibleActions } from './useVisibleActions';
import { CODE_LENGTH, VerificationCodeInput } from './VerificationCodeInput';

export type CodeEnd = 'code-ended' | 'email-in-use';

const FIELD_PROBLEMS = {
  'short-code': 'Enter all 8 digits.',
  'wrong-code': 'That code isn’t right. Use the one in the newest email.',
  unchecked: 'We couldn’t check the code. Check your connection and try again.',
};

type FieldProblem = keyof typeof FIELD_PROBLEMS;
type RequestProblem = 'email-off' | Exclude<PasswordFormProblem, 'wrong-password' | 'rate-limited'>;

function isFieldProblem(problem: FieldProblem | RequestProblem | null): problem is FieldProblem {
  return problem !== null && problem in FIELD_PROBLEMS;
}

function requestProblemText(problem: RequestProblem) {
  if (problem === 'email-off') return EMAIL_IS_OFF;
  return passwordProblemText(problem, { waitLabel: undefined, nothingDone: NOTHING_DONE });
}

function codeEndText(codeEnd: CodeEnd, { limit, waitLabel }: NextCode): ReactNode {
  if (codeEnd === 'email-in-use') return 'Another Revue account uses this email. Use a different one.';
  if (limit?.outcome === 'no-more-codes') {
    return `This code no longer works. You can send a new one after ${nextCodeTime(limit.retryDeadline)}.`;
  }
  if (!waitLabel) return 'This code no longer works. Send a new one.';
  return (
    <>
      This code no longer works. You can send a new one <CountedWait>{waitLabel}</CountedWait>.
    </>
  );
}

type Exit =
  | { kind: 'cancel'; onClose: () => void; onCanceled: () => void }
  /** Keeps the waiting address, so its code still works in Account. */
  | { kind: 'skip'; onSkip: () => void };

type RecoveryEmailCodeFormProps = {
  waitingAddress: string;
  verified: string | null;
  arrival: 'opened' | 'sent-code' | 'went-back';
  networkLimitOnArrival: NetworkLimit | undefined;
  codeEnd: CodeEnd | null;
  nextCode: NextCode;
  onBusyChange: (busy: boolean) => void;
  onCodeEnd: (codeEnd: CodeEnd | null) => void;
  onEdit: () => void;
  exit: Exit;
  pathAfterSignIn: string;
  className: string;
  onConfirmed: (email: RecoveryEmail) => void;
  onChangedElsewhere: (email: RecoveryEmail) => void;
};

export function RecoveryEmailCodeForm({
  waitingAddress,
  verified,
  arrival,
  networkLimitOnArrival,
  codeEnd,
  nextCode,
  onBusyChange,
  onCodeEnd,
  onEdit,
  exit,
  pathAfterSignIn,
  className,
  onConfirmed,
  onChangedElsewhere,
}: Readonly<RecoveryEmailCodeFormProps>) {
  const gateway = useAccountGateway();
  const signInAgain = useSessionExpiredRedirect();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const [digits, setDigits] = useState('');
  const [problem, setProblem] = useState<FieldProblem | RequestProblem | null>(null);
  const [running, setRunning] = useState<'confirm' | 'send' | 'cancel' | null>(null);
  const [newCodes, setNewCodes] = useState(0);
  const [networkLimit, setNetworkLimit] = useState(networkLimitOnArrival ?? null);
  const networkWait = useRetryWait(networkLimitOnArrival?.retryDeadline);
  const form = useRef<HTMLFormElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const editLink = useRef<HTMLButtonElement>(null);
  const leaveButton = useRef<HTMLButtonElement>(null);
  const mainButton = useRef<HTMLButtonElement>(null);
  const focusedFor = useRef(codeEnd);
  const codeId = useId();
  const sentToId = useId();
  const waitingAddressId = useId();
  const problemId = useId();
  const busy = running !== null;
  const sentTo = `${sentToId} ${waitingAddressId}`;
  const noMoreCodes = nextCode.limit?.outcome === 'no-more-codes';
  useTouchFieldVisibility(form);
  useVisibleActions(leaveButton, networkLimit ?? codeEnd ?? problem ?? noMoreCodes);

  useLayoutEffect(() => {
    let target: HTMLElement | null = null;
    if (arrival === 'sent-code' || newCodes > 0) target = codeField.current ?? mainButton.current;
    else if (arrival === 'went-back') target = editLink.current ?? mainButton.current;
    target?.focus({ preventScroll: true });
  }, [arrival, newCodes]);

  // The field and the main button take each other's place, and the one that leaves can hold the focus.
  useEffect(() => {
    if (codeEnd === focusedFor.current) return;
    focusedFor.current = codeEnd;
    (codeEnd ? mainButton : codeField).current?.focus({ preventScroll: true });
  }, [codeEnd]);

  function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape' || exit.kind === 'skip') return;
    event.preventDefault();
    if (!busy) exit.onClose();
  }

  function showFieldProblem(fieldProblem: FieldProblem) {
    setProblem(fieldProblem);
    codeField.current?.focus({ preventScroll: true });
  }

  async function run<Result extends object>(request: 'confirm' | 'send' | 'cancel', send: () => Promise<Result>) {
    setRunning(request);
    onBusyChange(true);
    setProblem(null);
    setNetworkLimit(null);
    const result = await send();
    setRunning(null);
    onBusyChange(false);
    return result;
  }

  async function confirm(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || codeEnd) return;
    if (digits.length < CODE_LENGTH) {
      showFieldProblem('short-code');
      return;
    }
    const result = await run('confirm', () => confirmAddress(gateway, waitingAddress, digits));
    switch (result.outcome) {
      case 'confirmed':
        onConfirmed(result.email);
        return;
      case 'not-waiting':
        onChangedElsewhere(result.email);
        return;
      case 'signed-out':
        signInAgain(pathAfterSignIn);
        return;
      case 'code-ended':
      case 'email-in-use':
        onCodeEnd(result.outcome);
        return;
      case 'wrong-code':
        showFieldProblem('wrong-code');
        return;
      case 'unconfirmed':
        setProblem('unchecked');
        return;
      default:
        setProblem(result.outcome);
    }
  }

  async function sendAgain() {
    const result = await run('send', () => sendNewCode(gateway, waitingAddress));
    switch (result.outcome) {
      case 'confirmed':
        onConfirmed(result.email);
        return;
      case 'not-waiting':
        onChangedElsewhere(result.email);
        return;
      case 'sent':
        onCodeEnd(null);
        nextCode.pauseAfterSending();
        setDigits('');
        setNewCodes(newCodes + 1);
        return;
      case 'code-pause':
      case 'no-more-codes':
        nextCode.limitCodes(result);
        codeField.current?.focus({ preventScroll: true });
        return;
      case 'network-busy':
      case 'network-day-limit':
        networkWait.startWait(result.retryDeadline);
        setNetworkLimit(result);
        return;
      case 'signed-out':
        signInAgain(pathAfterSignIn);
        return;
      case 'code-ended':
        onCodeEnd('code-ended');
        return;
      case 'unconfirmed':
        // The new code may still have been sent, so the learner needs the field to type it.
        onCodeEnd(null);
        break;
    }
    setProblem(result.outcome);
  }

  async function leave() {
    if (exit.kind === 'skip') {
      exit.onSkip();
      return;
    }
    const result = await run('cancel', () => cancelWaitingEmail(gateway));
    if (result.outcome === 'canceled') exit.onCanceled();
    else if (result.outcome === 'signed-out') signInAgain(pathAfterSignIn);
    else setProblem(result.outcome);
  }

  return (
    <form
      ref={form}
      aria-busy={busy}
      onFocus={firstInput}
      onInput={firstInput}
      onSubmit={(event) => void confirm(event)}
      className={className}
    >
      <div className="grid content-start gap-3 text-label text-muted wrap-anywhere">
        <SentTo
          labelId={sentToId}
          addressId={waitingAddressId}
          address={waitingAddress}
          editRef={editLink}
          onEdit={codeEnd === 'email-in-use' ? undefined : onEdit}
          busy={busy}
          onKeyDown={closeOnEscape}
        />
        {verified && (
          <p className="text-pretty">
            <strong className="font-semibold text-ink">{verified}</strong> stays until you confirm the new one.
          </p>
        )}
      </div>
      <div className={settingControls}>
        {codeEnd === null && (
          <FieldLayout htmlFor={codeId} label="8-digit code">
            <VerificationCodeInput
              ref={codeField}
              id={codeId}
              name="code"
              readOnly={busy}
              digits={digits}
              onDigitsChange={setDigits}
              onKeyDown={closeOnEscape}
              aria-invalid={problem === 'short-code' || problem === 'wrong-code' || undefined}
              aria-describedby={isFieldProblem(problem) ? `${problemId} ${sentTo}` : sentTo}
            />
          </FieldLayout>
        )}
        <CodeMessage
          id={problemId}
          problem={problem}
          networkLimitText={
            networkLimit && (
              <NetworkLimitText
                limit={networkLimit}
                waitLabel={networkWait.waitLabel}
                reason={CODES_SENT_FROM_NETWORK}
              />
            )
          }
          codeEnd={codeEnd}
          nextCode={nextCode}
        />
        {codeEnd === null && !noMoreCodes && (
          <ResendCode
            nextCode={nextCode}
            sending={running === 'send'}
            unavailable={busy}
            onSend={() => void sendAgain()}
            onKeyDown={closeOnEscape}
          />
        )}
        <InlineConfirmationActions className={settingActions} endAligned>
          <FocusKeepingButton
            ref={leaveButton}
            className={keepChoiceButton}
            unavailable={busy}
            onClick={() => void leave()}
            onKeyDown={closeOnEscape}
          >
            {exit.kind === 'skip' ? 'Skip' : 'Cancel'}
          </FocusKeepingButton>
          <MainButton
            ref={mainButton}
            codeEnd={codeEnd}
            running={running}
            sendingBlocked={nextCode.limit !== null}
            onSend={() => void sendAgain()}
            onEdit={onEdit}
            onKeyDown={closeOnEscape}
          />
        </InlineConfirmationActions>
      </div>
    </form>
  );
}

type SentToProps = {
  labelId: string;
  addressId: string;
  address: string;
  editRef: Ref<HTMLButtonElement>;
  /** Left out when the form's main button edits the address. */
  onEdit?: () => void;
  busy: boolean;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

function SentTo({ labelId, addressId, address, editRef, onEdit, busy, onKeyDown }: Readonly<SentToProps>) {
  return (
    <div className="flex flex-wrap content-start items-center justify-between gap-x-3 @min-[34rem]:grid @min-[34rem]:grid-cols-[minmax(0,1fr)]">
      <span id={labelId}>Code sent to</span>
      {onEdit && (
        <FocusKeepingButton
          ref={editRef}
          className={`${textButton} aria-disabled:text-muted @max-[34rem]:-my-3 @max-[34rem]:-me-2 @min-[34rem]:order-last @min-[34rem]:-ms-2 @min-[34rem]:-mb-2 @min-[34rem]:justify-self-start`}
          unavailable={busy}
          onClick={onEdit}
          onKeyDown={onKeyDown}
        >
          Edit email
        </FocusKeepingButton>
      )}
      <strong id={addressId} className="min-w-0 basis-full font-semibold text-ink wrap-anywhere">
        {address}
      </strong>
    </div>
  );
}

type CodeMessageProps = {
  id: string;
  problem: FieldProblem | RequestProblem | null;
  networkLimitText: ReactNode;
  codeEnd: CodeEnd | null;
  nextCode: NextCode;
};

function CodeMessage({ id, problem, networkLimitText, codeEnd, nextCode }: Readonly<CodeMessageProps>) {
  if (isFieldProblem(problem)) {
    return (
      <ProblemMessage id={id} className="-mt-1">
        {FIELD_PROBLEMS[problem]}
      </ProblemMessage>
    );
  }
  if (problem) return <ProblemMessage>{requestProblemText(problem)}</ProblemMessage>;
  if (networkLimitText) return <ProblemMessage>{networkLimitText}</ProblemMessage>;
  if (codeEnd) return <ProblemMessage>{codeEndText(codeEnd, nextCode)}</ProblemMessage>;
  if (nextCode.limit?.outcome !== 'no-more-codes') return null;
  return (
    <ProblemMessage>
      We can’t send another code until {nextCodeTime(nextCode.limit.retryDeadline)}. The newest one still works.
    </ProblemMessage>
  );
}

type MainButtonProps = {
  ref: Ref<HTMLButtonElement>;
  codeEnd: CodeEnd | null;
  running: 'confirm' | 'send' | 'cancel' | null;
  sendingBlocked: boolean;
  onSend: () => void;
  onEdit: () => void;
  onKeyDown: (event: KeyboardEvent<HTMLElement>) => void;
};

function MainButton({ codeEnd, running, sendingBlocked, onSend, onEdit, ...button }: Readonly<MainButtonProps>) {
  const look = `${indigoGlassButton} ${confirmationChoiceButton}`;
  const busy = running !== null;
  if (codeEnd === 'email-in-use') {
    return (
      <FocusKeepingButton {...button} key="edit" className={look} unavailable={busy} onClick={onEdit}>
        Edit email
      </FocusKeepingButton>
    );
  }
  if (codeEnd === 'code-ended') {
    return (
      <FocusKeepingButton {...button} key="send" className={look} unavailable={busy || sendingBlocked} onClick={onSend}>
        {running === 'send' ? 'Sending…' : 'Send code'}
      </FocusKeepingButton>
    );
  }
  return (
    <FocusKeepingButton
      {...button}
      key="confirm"
      type="submit"
      data-kept-with-field
      className={look}
      unavailable={busy}
    >
      {running === 'confirm' ? 'Checking…' : 'Confirm'}
    </FocusKeepingButton>
  );
}
