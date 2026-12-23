import { KeyRound } from 'lucide-react';
import { useLayoutEffect, useRef, useState, type SubmitEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { safeAccountReturnPath } from '../../../shared/navigation/accountReturnPath';
import { FORGOT_PASSWORD_PATH, pathWithReturnTo, signInPath } from '../../../shared/navigation/paths';
import { routeState, type RouteState } from '../../../shared/navigation/routeState';
import { useGoBack } from '../../../shared/navigation/useGoBack';
import { indigoGlassButton, textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { FormLayout } from '../../../shared/ui/FormLayout';
import { HomeLink } from '../../../shared/ui/HeaderLinks';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { MessageScreen } from '../../../shared/ui/MessageScreen';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { AccountNameField } from './AccountNameField';
import { useAccountGateway } from './AccountProvider';
import { nextCodeTime } from './recoveryEmailProblems';
import { lastResetCodeRequest, noteResetCodeRequest, resetCodePause } from './resetCodeRequest';
import { ResetActions, ResetSupport } from './ResetFormParts';
import { ResetPasswordForm } from './ResetPasswordForm';
import { useNextCode } from './useNextCode';
import { useResetRefusal } from './useResetRefusal';
import { useStillShown } from './useStillShown';
import { useVisibleActions } from './useVisibleActions';

/** The step and the name live in the history entry, so a reload or a dropped page comes back to the same place. */
export function ForgotPasswordPage() {
  const { resetStep, accountName = '' } = routeState(useLocation());
  const [search] = useSearchParams();
  const returnPath = safeAccountReturnPath(search.get('returnTo'));
  const [name, setName] = useState(accountName || (lastResetCodeRequest()?.name ?? ''));
  const [codeJustSent, setCodeJustSent] = useState(false);
  useLayoutEffect(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }), [resetStep]);

  if (resetStep === 'answer-lost') return <ResetAnswerLost name={accountName} returnPath={returnPath} />;
  if (resetStep === 'code') {
    return (
      <ResetPasswordForm
        knownName={accountName}
        name={name}
        onNameChange={setName}
        startsAtCode={codeJustSent}
        returnPath={returnPath}
      />
    );
  }
  return <AskForResetCode name={name} onNameChange={setName} onLeave={setCodeJustSent} returnPath={returnPath} />;
}

type AskForResetCodeProps = {
  name: string;
  onNameChange: (name: string) => void;
  onLeave: (codeJustSent: boolean) => void;
  returnPath: string | null;
};

function AskForResetCode({ name, onNameChange, onLeave, returnPath }: Readonly<AskForResetCodeProps>) {
  const gateway = useAccountGateway();
  const navigate = useNavigate();
  const goBack = useGoBack(signInPath(returnPath));
  const firstInput = useFirstInput(gateway.prepareWrite);
  const headingFocus = useFocusOnMount<HTMLHeadingElement>();
  const nextCode = useNextCode();
  const { refusal, refuse, forgetRefusal, waiting, message } = useResetRefusal(nextCode, 'we didn’t send a code');
  const [nameMissing, setNameMissing] = useState(false);
  const [sending, setSending] = useState(false);
  const nameField = useRef<HTMLInputElement>(null);
  const back = useRef<HTMLButtonElement>(null);
  const stillShown = useStillShown();
  const thisPage = pathWithReturnTo(FORGOT_PASSWORD_PATH, returnPath);
  const typedName = name.trim();
  const codeStep: RouteState = { resetStep: 'code', accountName: typedName };
  useVisibleActions(back, refusal ?? nextCode.limit ?? nameMissing);

  async function openCodeStep() {
    onLeave(true);
    await navigate(thisPage, { state: codeStep });
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending || waiting || nextCode.limit) return;
    setNameMissing(!typedName);
    forgetRefusal();
    if (!typedName) {
      nameField.current?.focus({ preventScroll: true });
      return;
    }
    if (resetCodePause(typedName)) {
      await openCodeStep();
      return;
    }
    setSending(true);
    const result = await gateway.requestResetCode(typedName);
    if (result.outcome === 'accepted') noteResetCodeRequest(typedName);
    if (!stillShown()) return;
    setSending(false);
    if (result.outcome === 'accepted') await openCodeStep();
    else refuse(result);
  }

  return (
    <FormLayout top={<HomeLink />}>
      <h1 {...headingFocus} className="public-page-title text-balance outline-none">
        Forgot password?
      </h1>
      <p className="mt-3 text-body text-pretty text-muted">We’ll send a code to your recovery email.</p>
      <form
        noValidate
        aria-busy={sending}
        onFocus={firstInput}
        onInput={firstInput}
        onSubmit={(event) => void submit(event)}
        className="mt-5 grid grid-cols-[minmax(0,1fr)] gap-4"
      >
        <AccountNameField
          ref={nameField}
          name={name}
          readOnly={sending}
          missing={nameMissing}
          onNameChange={onNameChange}
        />
        {nextCode.limit ? (
          <ProblemMessage>We can’t send a code until {nextCodeTime(nextCode.limit.retryDeadline)}.</ProblemMessage>
        ) : (
          message && <ProblemMessage>{message}</ProblemMessage>
        )}
        <ResetActions
          backRef={back}
          busy={sending}
          mainUnavailable={waiting || nextCode.limit !== null}
          onBack={goBack}
          label={sending ? 'Sending…' : 'Send code'}
        />
      </form>
      {refusal !== 'email-off' && (
        <ResetSupport question="No recovery email?">
          <Link
            to={thisPage}
            replace={false}
            state={codeStep}
            onClick={() => onLeave(false)}
            className={`${textLink} ${textLinkTarget}`}
          >
            I already have a code
          </Link>
        </ResetSupport>
      )}
    </FormLayout>
  );
}

function ResetAnswerLost({ name, returnPath }: Readonly<{ name: string; returnPath: string | null }>) {
  const state: RouteState = { accountName: name };
  return (
    <MessageScreen
      icon={KeyRound}
      title="Sign in to check your password"
      action={
        <Link replace to={signInPath(returnPath)} state={state} className={indigoGlassButton}>
          Sign in
        </Link>
      }
    >
      The connection dropped before we got an answer. Try your new password. If it doesn’t work, ask for a new code.
    </MessageScreen>
  );
}
