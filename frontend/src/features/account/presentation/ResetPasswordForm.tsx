import { useId, useLayoutEffect, useRef, useState, type SubmitEvent } from 'react';
import { useNavigate } from 'react-router';
import { FORGOT_PASSWORD_PATH, pathWithReturnTo, signInPath } from '../../../shared/navigation/paths';
import { usePublicSession } from '../../../shared/navigation/publicSession';
import type { RouteState } from '../../../shared/navigation/routeState';
import { useGoBack } from '../../../shared/navigation/useGoBack';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { FormLayout } from '../../../shared/ui/FormLayout';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { toast } from '../../../shared/ui/toast';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import type { PasswordResetResult } from '../application/account';
import { AccountNameField } from './AccountNameField';
import { useAccountGateway } from './AccountProvider';
import { NewPasswordField } from './NewPasswordField';
import { nextCodeTime } from './recoveryEmailProblems';
import { ResendCode } from './ResendCode';
import { askedForResetCode, forgetResetCodeRequest, noteResetCodeRequest, resetCodePause } from './resetCodeRequest';
import { ResetActions, ResetSupport } from './ResetFormParts';
import { useNextCode } from './useNextCode';
import { useResetRefusal } from './useResetRefusal';
import { useSessionCheck } from './useSessionCheck';
import { useStillShown } from './useStillShown';
import { useVisibleActions } from './useVisibleActions';
import { CODE_LENGTH, VerificationCodeInput } from './VerificationCodeInput';

const CODE_PROBLEMS = {
  'short-code': 'Enter all 8 digits.',
  'wrong-code': 'That code isn’t right or no longer works. Use the one in the newest email, or send a new code.',
};

type FieldProblem = 'no-name' | keyof typeof CODE_PROBLEMS | { refusedPassword: string };

type ResetPasswordFormProps = {
  /** The name typed before this page opened, or empty when this page has to ask for it. */
  knownName: string;
  name: string;
  onNameChange: (name: string) => void;
  startsAtCode: boolean;
  returnPath: string | null;
};

export function ResetPasswordForm({
  knownName,
  name,
  onNameChange,
  startsAtCode,
  returnPath,
}: Readonly<ResetPasswordFormProps>) {
  const gateway = useAccountGateway();
  const navigate = useNavigate();
  const thisPage = pathWithReturnTo(FORGOT_PASSWORD_PATH, returnPath);
  const goBack = useGoBack(thisPage);
  const firstInput = useFirstInput(gateway.prepareWrite);
  const headingFocus = useFocusOnMount<HTMLHeadingElement>(!startsAtCode);
  const nextCode = useNextCode(resetCodePause(knownName));
  const { refusal, refuse, forgetRefusal, waiting, message } = useResetRefusal(
    nextCode,
    'your password hasn’t changed',
  );
  const [askedHere, setAskedHere] = useState(() => askedForResetCode(knownName));
  const [digits, setDigits] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [problem, setProblem] = useState<FieldProblem | null>(null);
  const [running, setRunning] = useState<'send' | 'change' | null>(null);
  const nameField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const newCodeMessage = useRef<HTMLParagraphElement>(null);
  const stillShown = useStillShown();
  const session = usePublicSession();
  const checkSession = useSessionCheck();
  const codeId = useId();
  const sentenceId = useId();
  const problemId = useId();
  const accountName = knownName || name.trim();
  const busy = running !== null;
  const dailyLimit = nextCode.limit?.outcome === 'no-more-codes' ? nextCode.limit : null;
  const newCodeRefused = refusal === 'email-off' || refusal === 'network-day-limit';
  const codeProblem = typeof problem === 'string' && problem !== 'no-name' ? problem : null;
  useVisibleActions(refusal === 'network-day-limit' ? newCodeMessage : back, problem ?? refusal ?? dailyLimit);

  useLayoutEffect(() => {
    if (startsAtCode) codeField.current?.focus({ preventScroll: true });
  }, [startsAtCode]);

  function showProblem(fieldProblem: FieldProblem) {
    setProblem(fieldProblem);
    let field = codeField;
    if (fieldProblem === 'no-name') field = nameField;
    else if (typeof fieldProblem === 'object') field = passwordField;
    field.current?.focus({ preventScroll: true });
  }

  async function run<Result>(request: 'send' | 'change', send: () => Promise<Result>) {
    setRunning(request);
    setProblem(null);
    forgetRefusal();
    const result = await send();
    setRunning(null);
    return result;
  }

  async function sendNewCode() {
    if (!accountName) {
      showProblem('no-name');
      return;
    }
    const result = await run('send', () => gateway.requestResetCode(accountName));
    if (result.outcome === 'accepted') noteResetCodeRequest(accountName);
    if (!stillShown()) return;
    if (result.outcome !== 'accepted') {
      refuse(result);
      return;
    }
    nextCode.pauseAfterSending();
    setAskedHere(true);
    setDigits('');
    codeField.current?.focus({ preventScroll: true });
    const state: RouteState = { resetStep: 'code', accountName };
    if (!knownName) await navigate(thisPage, { replace: true, state });
  }

  async function changePassword(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || waiting) return;
    if (!accountName) {
      showProblem('no-name');
      return;
    }
    if (digits.length < CODE_LENGTH) {
      showProblem('short-code');
      return;
    }
    setProblem(null);
    if (!event.currentTarget.reportValidity()) return;
    const result = await run('change', async () => {
      const answer = await gateway.resetPassword({ name: accountName, code: digits, newPassword });
      if (session === 'signed-out' || !mayHaveEndedSession(answer)) return answer;
      const stillSignedIn = await checkSession();
      if (!stillSignedIn) return answer;
      return answer.outcome === 'changed'
        ? ({ outcome: 'other-account-changed' } as const)
        : ({ outcome: 'unconfirmed' } as const);
    });
    switch (result.outcome) {
      case 'changed':
      case 'other-account-changed':
        forgetResetCodeRequest();
        toast.show({
          tone: 'success',
          title: 'Password changed',
          detail:
            result.outcome === 'changed'
              ? 'Your other devices are signed out.'
              : 'The other account is signed out on every device.',
        });
        await leaveFor(signInPath(returnPath), { accountName });
        return;
      case 'answer-lost':
        await leaveFor(thisPage, { resetStep: 'answer-lost', accountName });
        return;
      case 'wrong-code':
        showProblem('wrong-code');
        return;
      case 'not-accepted':
        showProblem({ refusedPassword: result.reason });
        return;
      default:
        refuse(result);
    }
  }

  async function leaveFor(path: string, state: RouteState) {
    if (stillShown()) await navigate(path, { replace: true, state });
  }

  return (
    <FormLayout top={<HomeLink />}>
      <h1 {...headingFocus} className="public-page-title text-balance outline-none">
        Change password
      </h1>
      <p id={sentenceId} className="mt-3 text-label text-pretty text-muted wrap-anywhere">
        <AboutTheCode name={knownName} asked={askedHere} />
      </p>
      {session === 'signed-in' && (
        <p className="mt-2 text-label text-pretty text-muted">This signs you out on every device.</p>
      )}
      {/* The browser checks only the password, after this form's own checks of the fields above it. */}
      <form
        noValidate
        aria-busy={busy}
        onFocus={firstInput}
        onInput={firstInput}
        onSubmit={(event) => void changePassword(event)}
        className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-4"
      >
        {knownName ? (
          // Password managers save the new password under this name.
          <input type="text" name="username" autoComplete="username" value={knownName} readOnly hidden />
        ) : (
          <AccountNameField
            ref={nameField}
            name={name}
            readOnly={busy}
            missing={problem === 'no-name'}
            onNameChange={onNameChange}
          />
        )}
        <FieldLayout htmlFor={codeId} label="8-digit code">
          <VerificationCodeInput
            ref={codeField}
            id={codeId}
            name="code"
            readOnly={busy}
            digits={digits}
            onDigitsChange={setDigits}
            aria-invalid={codeProblem !== null || undefined}
            aria-describedby={codeProblem ? `${problemId} ${sentenceId}` : sentenceId}
          />
          {codeProblem && (
            <ProblemMessage id={problemId} className="mt-3">
              {CODE_PROBLEMS[codeProblem]}
            </ProblemMessage>
          )}
        </FieldLayout>
        <div className="grid grid-cols-[minmax(0,1fr)] scroll-mb-4 gap-4">
          {newCodeRefused && <ProblemMessage ref={newCodeMessage}>{message}</ProblemMessage>}
          {refusal !== 'email-off' && dailyLimit && (
            <ProblemMessage>
              We can’t send another code until {nextCodeTime(dailyLimit.retryDeadline)}. The newest one works for 30
              minutes.
            </ProblemMessage>
          )}
          {refusal !== 'email-off' && !dailyLimit && (
            <ResendCode
              nextCode={nextCode}
              sending={running === 'send'}
              unavailable={busy || waiting}
              onSend={() => void sendNewCode()}
            />
          )}
        </div>
        <NewPasswordField
          ref={passwordField}
          password={newPassword}
          readOnly={busy}
          refusal={typeof problem === 'object' ? problem?.refusedPassword : undefined}
          onPasswordChange={setNewPassword}
        />
        {refusal !== null && !newCodeRefused && <ProblemMessage>{message}</ProblemMessage>}
        <ResetActions
          backRef={back}
          busy={busy}
          mainUnavailable={waiting}
          onBack={goBack}
          label={running === 'change' ? 'Changing…' : 'Change'}
        />
      </form>
      {refusal !== 'email-off' && <ResetSupport question="Still no code?" />}
    </FormLayout>
  );
}

function mayHaveEndedSession({ outcome }: PasswordResetResult) {
  return outcome === 'changed' || outcome === 'answer-lost';
}

/** True for every name, so it never shows whether an account exists. */
function AboutTheCode({ name, asked }: Readonly<{ name: string; asked: boolean }>) {
  if (!name) return 'Use the newest code we sent. It works for 30 minutes.';
  const shownName = <strong className="font-semibold text-ink">{name}</strong>;
  if (!asked) return <>Use the newest code we sent for {shownName}. It works for 30 minutes.</>;
  return (
    <>
      We email a code only if {shownName} {name.includes('@') ? 'is' : 'has'} a recovery email, up to 2&nbsp;a&nbsp;day.
    </>
  );
}
