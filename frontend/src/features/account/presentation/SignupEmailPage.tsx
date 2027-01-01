import { Check, CircleAlert } from 'lucide-react';
import { useLayoutEffect, useState } from 'react';
import { Navigate, useLocation, useNavigate, useOutletContext } from 'react-router';
import { TODAY_PATH } from '../../../shared/navigation/paths';
import { routeState } from '../../../shared/navigation/routeState';
import { indigoGlassButton, keepChoiceButton, textLink, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { FormCard } from '../../../shared/ui/FormLayout';
import { ReadActionButton } from '../../../shared/ui/InlineRetryPanel';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { MessageCard } from '../../../shared/ui/MessageCard';
import { toast, type ToastMessage } from '../../../shared/ui/toast';
import { useFocusOnMount } from '../../../shared/ui/useFocusOnMount';
import { WhenSlow } from '../../../shared/ui/WhenSlow';
import type { AccountProfile, CodeNotSent, RecoveryEmail } from '../application/account';
import { nextCodeTime } from './recoveryEmailProblems';
import { RecoveryEmailCodeForm } from './RecoveryEmailCodeForm';
import { SignupEmailForm } from './SignupEmailForm';
import { useRecoveryEmailSteps, useSavedRecoveryEmail } from './useRecoveryEmailSteps';
import { DeckToSaveNote } from './DeckToSaveNote';
import { useSignupReturnPath } from './useSignupReturnPath';
import { useStillShown } from './useStillShown';

const stepForm = 'mb-[var(--touch-field-scroll-room,0px)] grid grid-cols-[minmax(0,1fr)]';

/** Asks a new learner for a recovery email. The saved state decides the step, so a reload comes back to it. */
export function SignupEmailPage() {
  const { username } = useOutletContext<AccountProfile>();
  const destination = useSignupReturnPath() ?? TODAY_PATH;
  const navigate = useNavigate();
  const stillShown = useStillShown();
  // Signup read it while the new session was still being checked, and a reload starts with nothing.
  const { saved, save } = useSavedRecoveryEmail(username, { refetchOnMount: false });

  function leave(notice?: ToastMessage) {
    if (notice) toast.show(notice);
    if (stillShown()) void navigate(destination, { replace: true });
  }

  if (saved.data) {
    return (
      <SignupEmailSteps
        username={username}
        email={saved.data}
        save={save}
        readAgain={() => void saved.refetch()}
        destination={destination}
        onLeave={leave}
      />
    );
  }
  if (saved.errorUpdateCount > 0) {
    return (
      <MessageCard
        as="section"
        icon={CircleAlert}
        tone="problem"
        title="We couldn’t load this page"
        heading="h1"
        actions={
          <>
            <button type="button" className={keepChoiceButton} onClick={() => leave()}>
              Skip
            </button>
            <ReadActionButton
              className={indigoGlassButton}
              disabled={saved.isFetching}
              label={saved.isFetching ? 'Retrying…' : 'Try again'}
              onClick={() => void saved.refetch()}
            />
          </>
        }
      >
        Check your connection and try again.
      </MessageCard>
    );
  }
  return (
    <WhenSlow>
      <LoadingStatus>Loading this page…</LoadingStatus>
    </WhenSlow>
  );
}

type SignupEmailStepsProps = {
  username: string;
  email: RecoveryEmail;
  save: (email: RecoveryEmail) => Promise<void>;
  readAgain: () => void;
  destination: string;
  onLeave: (notice?: ToastMessage) => void;
};

function SignupEmailSteps({ username, email, save, readAgain, destination, onLeave }: Readonly<SignupEmailStepsProps>) {
  const justCreated = routeState(useLocation()).createdAccount === username;
  const [emailWasOn] = useState(email.available);
  const [asksPassword, setAsksPassword] = useState(false);
  const [busy, setBusy] = useState(false);
  const steps = useRecoveryEmailSteps(email, save);
  const { step } = steps;
  const { waiting } = email;
  const showsCode = step.name === 'saved-state' && waiting !== null;
  useLayoutEffect(() => window.scrollTo({ top: 0, left: 0, behavior: 'instant' }), [showsCode]);

  if (email.verified !== null || (!emailWasOn && waiting === null)) return <Navigate to={destination} replace />;
  if (showsCode) {
    return (
      <FormCard>
        <StepTitle key="code" takesFocus={step.arrival === 'opened'}>
          Enter the code
        </StepTitle>
        <div className="@container mt-3">
          <RecoveryEmailCodeForm
            key={waiting}
            waitingAddress={waiting}
            verified={null}
            arrival={step.arrival}
            networkLimitOnArrival={step.networkLimit}
            codeEnd={steps.codeEnd}
            nextCode={steps.nextCode}
            onBusyChange={setBusy}
            onCodeEnd={steps.endCode}
            onEdit={steps.editAddress}
            exit={{ kind: 'skip', onSkip: () => onLeave() }}
            pathAfterSignIn={destination}
            className={`${stepForm} gap-5`}
            onConfirmed={(next) => {
              onLeave({ tone: 'success', title: 'Recovery email added' });
              void save(next);
            }}
            onChangedElsewhere={(next) => void save(next)}
          />
        </div>
      </FormCard>
    );
  }
  const { addressToCorrect, previousNotConfirmed } = step.name === 'address' ? step : {};
  return (
    <FormCard>
      {justCreated && step.name !== 'address' && <AccountCreated />}
      <StepTitle key="address" takesFocus={step.name !== 'address'}>
        Add a recovery email
      </StepTitle>
      <p className="mt-3 text-body text-pretty text-muted">
        Without one, you can’t reset a forgotten password, and you could lose this account.
      </p>
      <DeckToSaveNote returnTo={destination} />
      <SignupEmailForm
        key={String(previousNotConfirmed)}
        username={username}
        email={email}
        addressToCorrect={addressToCorrect}
        previousNotConfirmed={previousNotConfirmed}
        takesFocus={step.name === 'address'}
        asksPassword={asksPassword}
        onPasswordRequired={() => {
          setAsksPassword(true);
          // The server also asks for it once another device has confirmed an address.
          readAgain();
        }}
        pathAfterSignIn={destination}
        className={`${stepForm} mt-5 gap-4`}
        onSkip={() => onLeave()}
        onSent={steps.codeSent}
        onAlreadyWaiting={steps.alreadyWaiting}
        onNoFirstCode={(refusal) => onLeave(noFirstCodeNotice(refusal))}
        busy={busy}
        onBusyChange={setBusy}
      />
      {waiting !== null && (
        <div className="mt-4 flex justify-center border-t border-line pt-1 text-label">
          <FocusKeepingButton
            className={`${textLink} ${textLinkTarget}`}
            unavailable={busy}
            onClick={steps.goBackToCode}
          >
            I already have a code
          </FocusKeepingButton>
        </div>
      )}
    </FormCard>
  );
}

function noFirstCodeNotice(refusal: CodeNotSent): ToastMessage {
  if (refusal.outcome === 'email-off') {
    return {
      tone: 'info',
      title: 'We can’t send emails right now',
      detail: 'You can add your email later in Account.',
    };
  }
  return {
    tone: 'info',
    title: 'No more codes today',
    detail: `After ${nextCodeTime(refusal.retryDeadline)}, add your email in Account.`,
  };
}

function StepTitle({ takesFocus, children }: Readonly<{ takesFocus: boolean; children: string }>) {
  const headingFocus = useFocusOnMount<HTMLHeadingElement>(takesFocus);
  return (
    <h1 {...headingFocus} className="public-page-title text-balance outline-none">
      {children}
    </h1>
  );
}

function AccountCreated() {
  return (
    <output className="mb-4 flex items-start gap-2 text-label font-semibold text-ink">
      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-success" />
      Account created
    </output>
  );
}
