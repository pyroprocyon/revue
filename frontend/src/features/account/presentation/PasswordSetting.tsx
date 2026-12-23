import { useQueryClient } from '@tanstack/react-query';
import { KeyRound } from 'lucide-react';
import { useContext, useEffect, useId, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react';
import { ACCOUNT_PATH } from '../../../shared/navigation/paths';
import { useSessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { announceSessionChange } from '../../../shared/navigation/sessionChanges';
import { confirmationChoiceButton, indigoGlassButton, keepChoiceButton } from '../../../shared/ui/buttonStyles';
import { FieldHint, FieldLayout } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { toast } from '../../../shared/ui/toast';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import { changePassword } from '../application/passwordChange';
import { recoveryEmailQuery } from '../application/recoveryEmail';
import { useAccountGateway } from './AccountProvider';
import { PasswordInput } from './PasswordInput';
import { ForgottenPassword, passwordProblemText, type PasswordFormProblem } from './passwordProblems';
import { SettingDisclosure } from './SettingDisclosure';
import { settingActions, settingControls, settingForm } from './settingLayout';
import { hasUnconfirmedPasswordChange, noteUnconfirmedPasswordChange } from './unconfirmedPasswordChange';
import { useRetryWait } from './useRetryWait';
import { useVisibleActions } from './useVisibleActions';

const SHORTEST_NEW_PASSWORD = 8;

type FormProps = {
  username: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
};

type PasswordSettingProps = FormProps & {
  open: boolean;
  unavailable: boolean;
  onPress: () => void;
  onClose: () => void;
};

export function PasswordSetting({ username, busy, onBusyChange, onClose, ...row }: Readonly<PasswordSettingProps>) {
  const gateway = useAccountGateway();
  const client = useQueryClient();
  const labelId = useId();
  const rowButton = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const [changed, setChanged] = useState(false);

  function close() {
    onClose();
    requestFocus(rowButton.current);
  }

  return (
    <SettingDisclosure
      {...row}
      icon={KeyRound}
      label="Password"
      labelId={labelId}
      buttonRef={rowButton}
      value={changed && !row.open ? 'Changed just now' : undefined}
      valueIsDone
    >
      <PasswordForm
        username={username}
        busy={busy}
        onBusyChange={onBusyChange}
        onCancel={close}
        onChanged={() => {
          setChanged(true);
          // The change ends an email address that is still waiting for its code.
          void client.invalidateQueries({ queryKey: recoveryEmailQuery(gateway, username).queryKey });
          close();
          toast.show({ tone: 'success', title: 'Password changed', detail: 'Your other devices are signed out.' });
        }}
      />
    </SettingDisclosure>
  );
}

type ChangeOutcome = Awaited<ReturnType<typeof changePassword>>['outcome'];

function mayHaveChanged(outcome: ChangeOutcome, earlierTryUnconfirmed: boolean) {
  switch (outcome) {
    case 'unconfirmed':
    case 'session-ended':
      return true;
    // These don't show that the session still works, so an earlier try may be what ended it.
    case 'signed-out':
    case 'session-changed':
    case 'outdated-page':
      return earlierTryUnconfirmed;
    default:
      return false;
  }
}

function PasswordForm({
  username,
  busy,
  onBusyChange,
  onCancel,
  onChanged,
}: Readonly<FormProps & { onCancel: () => void; onChanged: () => void }>) {
  const gateway = useAccountGateway();
  const signInAgain = useSessionExpiredRedirect();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [problem, setProblem] = useState<PasswordFormProblem | { refusal: string } | null>(null);
  const { waitLabel, startWait } = useRetryWait();
  const answerWasLost = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const currentField = useRef<HTMLInputElement>(null);
  const newField = useRef<HTMLInputElement>(null);
  const currentId = useId();
  const newId = useId();
  const hintId = useId();
  const problemId = useId();
  const wrongPassword = problem === 'wrong-password';
  const refusal = typeof problem === 'object' ? problem?.refusal : undefined;
  useTouchFieldVisibility(form);
  useVisibleActions(cancel, problem);

  useEffect(() => {
    if (wrongPassword) currentField.current?.focus({ preventScroll: true });
    else if (refusal !== undefined) newField.current?.focus({ preventScroll: true });
  }, [wrongPassword, refusal]);

  function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!busy) onCancel();
  }

  function askToSignIn() {
    announceSessionChange();
    signInAgain(ACCOUNT_PATH);
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || waitLabel) return;
    onBusyChange(true);
    setProblem(null);
    const earlierTryUnconfirmed = answerWasLost.current || hasUnconfirmedPasswordChange();
    // Noted before the answer, because a phone can reload the page while it waits.
    noteUnconfirmedPasswordChange(true);
    const result = await changePassword(gateway, { currentPassword, newPassword });
    onBusyChange(false);
    noteUnconfirmedPasswordChange(mayHaveChanged(result.outcome, earlierTryUnconfirmed));
    switch (result.outcome) {
      case 'changed':
        onChanged();
        return;
      case 'session-ended':
      case 'signed-out':
        askToSignIn();
        return;
      case 'not-accepted':
        setProblem({ refusal: result.reason });
        return;
      case 'rate-limited':
        startWait(result.retryDeadline);
        break;
      case 'wrong-password':
        setCurrentPassword('');
        break;
      case 'unchanged':
        answerWasLost.current = true;
        break;
    }
    setProblem(result.outcome);
  }

  const message = problem !== null && (
    <ProblemMessage id={problemId} className={wrongPassword || refusal !== undefined ? '-mt-1' : ''}>
      {typeof problem === 'object'
        ? problem.refusal
        : passwordProblemText(problem, { waitLabel, nothingDone: 'your password hasn’t changed' })}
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
      <p className="text-label text-muted wrap-anywhere">This signs out your other devices.</p>
      <div className={settingControls}>
        {/* Password managers save the new password under this username. */}
        <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
        <FieldLayout htmlFor={currentId} label="Current password">
          <PasswordInput
            ref={currentField}
            id={currentId}
            name="currentPassword"
            toggleName="current password"
            autoComplete="current-password"
            required
            readOnly={busy}
            value={currentPassword}
            onChange={(event) => setCurrentPassword(event.target.value)}
            onKeyDown={closeOnEscape}
            aria-invalid={wrongPassword || undefined}
            aria-describedby={wrongPassword ? problemId : undefined}
          />
        </FieldLayout>
        {wrongPassword && (
          <div>
            {message}
            <ForgottenPassword className="-mb-3" />
          </div>
        )}
        <FieldLayout htmlFor={newId} label="New password">
          <PasswordInput
            ref={newField}
            id={newId}
            name="newPassword"
            toggleName="new password"
            showsTyping
            autoComplete="new-password"
            required
            minLength={SHORTEST_NEW_PASSWORD}
            readOnly={busy}
            value={newPassword}
            onChange={(event) => setNewPassword(event.target.value)}
            onKeyDown={closeOnEscape}
            aria-invalid={refusal !== undefined || undefined}
            aria-describedby={refusal === undefined ? hintId : problemId}
          />
          {refusal === undefined && (
            <FieldHint id={hintId} className="mt-1">
              8–64 characters. Spaces are welcome.
            </FieldHint>
          )}
        </FieldLayout>
        {!wrongPassword && message}
        <InlineConfirmationActions className={settingActions} endAligned>
          <FocusKeepingButton
            ref={cancel}
            className={keepChoiceButton}
            unavailable={busy}
            onClick={onCancel}
            onKeyDown={closeOnEscape}
          >
            Cancel
          </FocusKeepingButton>
          <FocusKeepingButton
            type="submit"
            data-kept-with-field
            className={`${indigoGlassButton} ${confirmationChoiceButton}`}
            unavailable={busy || waitLabel !== undefined}
            onKeyDown={closeOnEscape}
          >
            {busy ? 'Changing…' : 'Change'}
          </FocusKeepingButton>
        </InlineConfirmationActions>
      </div>
    </form>
  );
}
