import { Trash2 } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react';
import { ACCOUNT_PATH } from '../../../shared/navigation/paths';
import { useSessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { destructiveChoiceButton, keepChoiceButton } from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineConfirmationActions, InlineConfirmationHeading } from '../../../shared/ui/InlineConfirmation';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import { removeEmail } from '../application/recoveryEmail';
import { useAccountGateway } from './AccountProvider';
import { ForgottenPassword, passwordProblemText, type PasswordFormProblem } from './passwordProblems';
import { NOTHING_DONE } from './recoveryEmailProblems';
import { RevuePasswordField } from './RevuePasswordField';
import { settingActions, settingControls, settingForm } from './settingLayout';
import { useRetryWait } from './useRetryWait';
import { useVisibleActions } from './useVisibleActions';

type RecoveryEmailRemovalFormProps = {
  username: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onKeep: () => void;
  onRemoved: () => void;
};

export function RecoveryEmailRemovalForm({
  username,
  busy,
  onBusyChange,
  onKeep,
  onRemoved,
}: Readonly<RecoveryEmailRemovalFormProps>) {
  const gateway = useAccountGateway();
  const signInAgain = useSessionExpiredRedirect();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<PasswordFormProblem | null>(null);
  const { waitLabel, startWait } = useRetryWait();
  const form = useRef<HTMLFormElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const descriptionId = useId();
  const problemId = useId();
  const wrongPassword = problem === 'wrong-password';
  useTouchFieldVisibility(form);
  useVisibleActions(keep, problem);

  // Focus starts on Keep, so a phone doesn't open its keyboard over the question.
  useLayoutEffect(() => {
    keep.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    if (wrongPassword) passwordField.current?.focus({ preventScroll: true });
  }, [wrongPassword]);

  function keepOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!busy) onKeep();
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || waitLabel) return;
    onBusyChange(true);
    setProblem(null);
    const result = await removeEmail(gateway, password);
    onBusyChange(false);
    switch (result.outcome) {
      case 'removed':
        onRemoved();
        return;
      case 'signed-out':
        signInAgain(ACCOUNT_PATH);
        return;
      case 'rate-limited':
        startWait(result.retryDeadline);
        break;
      case 'wrong-password':
        setPassword('');
        break;
    }
    setProblem(result.outcome);
  }

  const message = problem && (
    <ProblemMessage id={problemId} className={wrongPassword ? '-mt-1' : ''}>
      {passwordProblemText(problem, { waitLabel, nothingDone: NOTHING_DONE })}
    </ProblemMessage>
  );

  return (
    <form
      ref={form}
      aria-labelledby={titleId}
      aria-describedby={descriptionId}
      aria-busy={busy}
      onFocus={firstInput}
      onInput={firstInput}
      onSubmit={(event) => void submit(event)}
      className={settingForm}
    >
      <div className="@min-[34rem]:pt-2">
        <InlineConfirmationHeading titleId={titleId} descriptionId={descriptionId} title="Remove recovery email?">
          Without it, you can’t reset a forgotten password, and you could lose this account.
        </InlineConfirmationHeading>
      </div>
      <div className={settingControls}>
        <RevuePasswordField
          ref={passwordField}
          username={username}
          password={password}
          readOnly={busy}
          wrongPasswordMessage={wrongPassword && message}
          problemId={problemId}
          onPasswordChange={setPassword}
          onKeyDown={keepOnEscape}
        />
        {!wrongPassword && message}
        {problem === 'rate-limited' && <ForgottenPassword username={username} className="-my-3" />}
        <InlineConfirmationActions className={settingActions} endAligned>
          <FocusKeepingButton
            ref={keep}
            className={keepChoiceButton}
            unavailable={busy}
            onClick={onKeep}
            onKeyDown={keepOnEscape}
          >
            Keep
          </FocusKeepingButton>
          <FocusKeepingButton
            type="submit"
            data-kept-with-field
            className={destructiveChoiceButton}
            unavailable={busy || waitLabel !== undefined}
            onKeyDown={keepOnEscape}
          >
            {/* The busy label takes the icon's room, so the buttons don't move or stack on a narrow phone. */}
            {!busy && <Trash2 aria-hidden="true" className="size-5 shrink-0 @max-[12rem]:hidden" />}
            {busy ? 'Removing…' : 'Remove'}
          </FocusKeepingButton>
        </InlineConfirmationActions>
      </div>
    </form>
  );
}
