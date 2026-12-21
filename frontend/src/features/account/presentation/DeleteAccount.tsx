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
import { destructiveChoiceButton, keepChoiceButton, textLinkTarget } from '../../../shared/ui/buttonStyles';
import { FieldLayout } from '../../../shared/ui/FieldLayout';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { ProblemMessage } from '../../../shared/ui/InlineWarning';
import { SettingDangerRow } from '../../../shared/ui/SettingSwitch';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { useFirstInput } from '../../../shared/ui/useFirstInput';
import { useTouchFieldVisibility } from '../../../shared/ui/useTouchFieldVisibility';
import { requestAccountDeletion } from '../application/accountDeletion';
import { useAccountGateway } from './AccountProvider';
import { BEFORE_REQUEST, DeletionTimeline } from './DeletionTimeline';
import { PasswordInput } from './PasswordInput';
import { useRetryWait } from './useRetryWait';

type Problem = 'wrong-password' | 'rate-limited' | 'session-changed' | 'outdated-page' | 'unchanged' | 'unconfirmed';

function problemText(problem: Problem, waitLabel: string | undefined) {
  switch (problem) {
    case 'wrong-password':
      return 'That password isn’t right.';
    case 'rate-limited':
      if (!waitLabel) return 'You can try again now. Your account hasn’t changed.';
      // Hidden from screen readers, which would otherwise read the alert again every second.
      return (
        <>
          Too many tries. You can try again <span aria-hidden="true">in {waitLabel}</span>
          <span className="sr-only">soon</span>. Your account hasn’t changed.
        </>
      );
    case 'session-changed':
      return 'Your sign-in changed in another tab, so nothing was deleted. Try again.';
    case 'outdated-page':
      return 'Revue changed while this page was open, so nothing was deleted. Go to Today, then try again later.';
    case 'unchanged':
      return 'We couldn’t reach Revue. Your account hasn’t changed. Check your connection and try again.';
    case 'unconfirmed':
      return 'We couldn’t confirm the request. Check your connection and try again.';
  }
}

const openCard = 'p-4 sm:p-5 scroll-mb-[calc(var(--workspace-action-rail-base,0.5rem)+0.5rem)]';
const actionsScrollMargin = 'scroll-mb-[calc(var(--workspace-action-rail-base,0rem)+1.5rem)]';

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
  const [problem, setProblem] = useState<Problem | null>(null);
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

  // A problem adds lines above the buttons, which can push them below the screen.
  useLayoutEffect(() => {
    const card = form.current?.closest('section');
    if (!card) return;
    // Only one scroll can run, because a second smooth scroll cancels the first.
    const room = window.innerHeight - Number.parseFloat(getComputedStyle(card).scrollMarginBottom || '0');
    const target = card.offsetHeight <= room ? card : keep.current?.parentElement;
    target?.scrollIntoView?.({ block: 'nearest' });
  }, [problem]);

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
        await leaveAccount({ deletionScheduledFor: result.purgeAfter });
        return;
      case 'maybe-scheduled':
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
              {problemText(problem, waitLabel)}
            </ProblemMessage>
          )}
          {problem === 'wrong-password' && (
            <p className="-mb-2 flex flex-wrap items-center gap-x-2 text-label text-muted">
              Forgot your password?
              <SupportLink className={`${textLinkTarget} -mx-2`}>Contact support</SupportLink>
            </p>
          )}
          <InlineConfirmationActions className={`mt-4 ${actionsScrollMargin}`} endAligned>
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
