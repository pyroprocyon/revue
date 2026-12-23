import { Trash2 } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type SubmitEvent } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { forgetLearnerBrowserData } from '../../../shared/navigation/learnerBrowserData';
import { ACCOUNT_DELETION_PATH, ACCOUNT_PATH } from '../../../shared/navigation/paths';
import type { RouteState } from '../../../shared/navigation/routeState';
import { useSessionExpiredRedirect } from '../../../shared/navigation/SessionExpiredRedirect';
import { announceSessionChange } from '../../../shared/navigation/sessionChanges';
import { saveSignedInHint } from '../../../shared/navigation/signedInHint';
import { destructiveChoiceButton, keepChoiceButton } from '../../../shared/ui/buttonStyles';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { SettingDangerRow } from '../../../shared/ui/SettingSwitch';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import { requestAccountDeletion } from '../application/accountDeletion';
import { useAccountGateway } from './AccountProvider';
import { BEFORE_REQUEST, DeletionTimeline } from './DeletionTimeline';
import { PasswordInput } from './PasswordInput';
import { ForgottenPassword, passwordProblemText, type PasswordFormProblem } from './passwordProblems';
import { settingActions } from './settingLayout';
import { useRetryWait } from './useRetryWait';
import { noteUnconfirmedPasswordChange } from './unconfirmedPasswordChange';
import { useVisibleActions } from './useVisibleActions';

const openCard = 'p-4 sm:p-5 scroll-mb-[calc(var(--workspace-action-rail-base,0.5rem)+0.5rem)]';

type FormProps = {
  username: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onClose: () => void;
};

export function DeleteAccount({
  open,
  onOpen,
  onClose,
  ...form
}: Readonly<FormProps & { open: boolean; onOpen: () => void }>) {
  const titleId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef(false);

  useLayoutEffect(() => {
    if (open || !returnFocus.current) return;
    returnFocus.current = false;
    trigger.current?.focus();
  }, [open]);

  return (
    <div className="@container mt-3">
      <section aria-labelledby={titleId} className={`rounded-card pearl-card ${open ? openCard : ''}`}>
        {open ? (
          <DeleteAccountForm
            {...form}
            titleId={titleId}
            onClose={() => {
              returnFocus.current = true;
              onClose();
            }}
          />
        ) : (
          <SettingDangerRow
            ref={trigger}
            titleId={titleId}
            label="Delete account"
            hint="You’ll have 7 days to change your mind."
            className="rounded-card px-4 py-2 sm:px-5"
            unavailable={form.busy}
            onClick={onOpen}
          />
        )}
      </section>
    </div>
  );
}

function DeleteAccountForm({
  username,
  busy,
  onBusyChange,
  titleId,
  onClose,
}: Readonly<FormProps & { titleId: string }>) {
  const gateway = useAccountGateway();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const signInAgain = useSessionExpiredRedirect();
  const firstInput = useFirstInput(gateway.prepareWrite);
  const [password, setPassword] = useState('');
  const [problem, setProblem] = useState<PasswordFormProblem | null>(null);
  const { waitLabel, startWait } = useRetryWait();
  const answerWasLost = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const keep = useRef<HTMLButtonElement>(null);
  const passwordField = useRef<HTMLInputElement>(null);
  const fieldId = useId();
  const problemId = useId();
  useTouchFieldVisibility(form);

  // Focus starts on Keep, so a phone doesn't open its keyboard over the timeline.
  useLayoutEffect(() => {
    keep.current?.focus({ preventScroll: true });
  }, []);

  useVisibleActions(keep, problem);

  useEffect(() => {
    if (problem === 'wrong-password') passwordField.current?.focus({ preventScroll: true });
  }, [problem]);

  function closeOnEscape(event: KeyboardEvent<HTMLElement>) {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    if (!busy) onClose();
  }

  function leaveAccount(state: RouteState) {
    forgetLearnerBrowserData(username);
    saveSignedInHint(false);
    queryClient.clear();
    return navigate(ACCOUNT_DELETION_PATH, { replace: true, state });
  }

  function leaveUnconfirmed() {
    announceSessionChange();
    return leaveAccount({ deletionUnconfirmed: true });
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || waitLabel) return;
    onBusyChange(true);
    setProblem(null);
    const result = await requestAccountDeletion(gateway, password);
    switch (result.outcome) {
      case 'scheduled':
        noteUnconfirmedPasswordChange(false);
        await leaveAccount({ deletionScheduledFor: result.purgeAfter });
        return;
      case 'session-ended':
        await leaveUnconfirmed();
        return;
      case 'signed-out':
        // An earlier try without an answer may be what signed this browser out.
        if (answerWasLost.current) {
          await leaveUnconfirmed();
          return;
        }
        signInAgain(ACCOUNT_PATH);
        return;
      case 'rate-limited':
        startWait(result.retryDeadline);
        setProblem('rate-limited');
        break;
      case 'wrong-password':
        setPassword('');
        setProblem('wrong-password');
        break;
      case 'unchanged':
      case 'unconfirmed':
        answerWasLost.current = true;
        setProblem(result.outcome);
        break;
      default:
        setProblem(result.outcome);
    }
    onBusyChange(false);
  }

  return (
    <form
      ref={form}
      aria-busy={busy}
      onFocus={firstInput}
      onInput={firstInput}
      onSubmit={(event) => void submit(event)}
    >
      <h2 id={titleId} className="text-body font-bold">
        Delete account?
      </h2>
      <div className="mt-2 grid grid-cols-[minmax(0,1fr)] gap-3 @min-[34rem]:grid-cols-2 @min-[34rem]:gap-6">
        <DeletionTimeline steps={BEFORE_REQUEST} />
        <div>
          {/* Password managers use the username to pick the saved password. */}
          <input type="text" name="username" autoComplete="username" value={username} readOnly hidden />
          <FieldLayout htmlFor={fieldId} label="Password">
            <PasswordInput
              ref={passwordField}
              id={fieldId}
              name="password"
              autoComplete="current-password"
              required
              readOnly={busy}
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              onKeyDown={closeOnEscape}
              aria-invalid={problem === 'wrong-password' || undefined}
              aria-describedby={problem ? problemId : undefined}
            />
          </FieldLayout>
          {problem && (
            <ProblemMessage id={problemId} className="mt-3">
              {passwordProblemText(problem, { waitLabel, nothingDone: 'nothing was deleted' })}
            </ProblemMessage>
          )}
          {(problem === 'wrong-password' || problem === 'rate-limited') && (
            <ForgottenPassword username={username} className="-mb-2" />
          )}
          <InlineConfirmationActions className={`mt-4 ${settingActions}`} endAligned>
            <FocusKeepingButton
              ref={keep}
              className={keepChoiceButton}
              unavailable={busy}
              onClick={onClose}
              onKeyDown={closeOnEscape}
            >
              Keep
            </FocusKeepingButton>
            <FocusKeepingButton
              type="submit"
              className={destructiveChoiceButton}
              unavailable={busy || waitLabel !== undefined}
              onKeyDown={closeOnEscape}
            >
              {/* The busy label takes the icon's room, so the buttons don't move or stack on a narrow phone. */}
              {!busy && <Trash2 aria-hidden="true" className="size-5 shrink-0" />}
              {busy ? 'Sending…' : 'Delete'}
            </FocusKeepingButton>
          </InlineConfirmationActions>
        </div>
      </div>
    </form>
  );
}
