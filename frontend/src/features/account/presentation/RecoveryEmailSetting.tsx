import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Mail, Trash2 } from 'lucide-react';
import { useContext, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { RECOVERY_EMAIL_HASH } from '../../../shared/navigation/paths';
import {
  accentSecondaryButton,
  confirmationChoiceButton,
  destructiveChoiceButton,
} from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { LoadingStatus } from '../../../shared/ui/LoadingFeedback';
import { toast } from '../../../shared/ui/toast';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import type { RecoveryEmail } from '../application/account';
import { recoveryEmailQuery } from '../application/recoveryEmail';
import { useAccountGateway } from './AccountProvider';
import { RecoveryEmailAddressForm } from './RecoveryEmailAddressForm';
import { RecoveryEmailCodeForm, type CodeEnd } from './RecoveryEmailCodeForm';
import { RecoveryEmailRemovalForm } from './RecoveryEmailRemovalForm';
import { SettingDisclosure } from './SettingDisclosure';
import { settingActions, settingColumns } from './settingLayout';
import { useNextCode, type NextCode } from './useNextCode';

const quietButton = `${accentSecondaryButton} ${confirmationChoiceButton}`;

type RecoveryEmailSettingProps = {
  username: string;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  open: boolean;
  unavailable: boolean;
  onPress: () => void;
  onClose: () => void;
};

/** The saved state decides the form, unless the learner chose to enter an address or to remove one. */
type Step =
  | { name: 'saved-state'; arrival: 'opened' | 'sent-code' | 'went-back' }
  | { name: 'address'; addressToCorrect?: string; previousNotConfirmed?: boolean }
  | { name: 'removal' };

function rowValue(email: RecoveryEmail, codeEnd: CodeEnd | null) {
  if (email.waiting !== null) return codeEnd ? 'Not confirmed' : 'Enter code';
  return email.verified ?? 'Not added';
}

/**
 * Adds `#recovery-email` to the page's address while the open row waits for a code. A phone can reload the page while
 * the learner reads their mail, and Account then opens the row again.
 */
function useWaitingHash(waitsForCode: boolean | undefined) {
  const { search, hash, state } = useLocation();
  const navigate = useNavigate();
  const isMarked = hash === RECOVERY_EMAIL_HASH;

  useEffect(() => {
    if (waitsForCode === undefined || waitsForCode === isMarked) return;
    void navigate({ search, hash: waitsForCode ? RECOVERY_EMAIL_HASH : '' }, { replace: true, state });
  }, [waitsForCode, isMarked, navigate, search, state]);
}

function useShownEmail(saved: RecoveryEmail | undefined, rowIsInUse: boolean) {
  const [wasOffered, setWasOffered] = useState(false);
  const [emailWasOn, setEmailWasOn] = useState(false);
  // No code can be checked while email is off, so only a learner who saw it on keeps the waiting address in view.
  const email = saved && !emailWasOn ? { ...saved, waiting: null } : saved;
  const isUseful = email !== undefined && (email.available || email.verified !== null);

  if (email?.available && !emailWasOn) setEmailWasOn(true);
  // Once offered, the row stays for this visit, so it can't disappear under the learner.
  if ((isUseful || rowIsInUse) && !wasOffered) setWasOffered(true);
  return { email, isHidden: email !== undefined && !isUseful && !wasOffered };
}

const JUST_OPENED: Step = { name: 'saved-state', arrival: 'opened' };

function useStep(email: RecoveryEmail | undefined, open: boolean) {
  const waiting = email?.waiting ?? null;
  const [step, setStep] = useState(JUST_OPENED);
  const [lastWaiting, setLastWaiting] = useState(waiting);

  if (!open && step !== JUST_OPENED) setStep(JUST_OPENED);
  if (waiting !== lastWaiting) {
    setLastWaiting(waiting);
    // A password change or another tab can end the address while its code is on screen.
    const endedOnScreen = open && step.name === 'saved-state' && waiting === null && email?.verified !== lastWaiting;
    if (endedOnScreen) setStep({ name: 'address', previousNotConfirmed: true });
  }
  return [step, setStep] as const;
}

/** Another tab can replace the form that holds the focus. The row then takes it, so it isn't lost to the page. */
function useFocusAfterReplacement(email: RecoveryEmail | undefined, open: boolean, row: RefObject<HTMLElement | null>) {
  const requestFocus = useContext(FocusRequestContext);
  const addresses = email && `${email.verified} ${email.waiting}`;
  const lastAddresses = useRef(addresses);

  useEffect(() => {
    const wereShown = lastAddresses.current;
    lastAddresses.current = addresses;
    if (wereShown === undefined || wereShown === addresses || !open) return;
    if (document.activeElement === document.body) requestFocus(row.current);
  }, [addresses, open, requestFocus, row]);
}

export function RecoveryEmailSetting({
  username,
  busy,
  onBusyChange,
  onClose,
  ...row
}: Readonly<RecoveryEmailSettingProps>) {
  const gateway = useAccountGateway();
  const client = useQueryClient();
  const query = recoveryEmailQuery(gateway, username);
  const saved = useQuery(query);
  const labelId = useId();
  const rowButton = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const nextCode = useNextCode();
  const [ended, setEnded] = useState<{ address: string; codeEnd: CodeEnd } | null>(null);
  const showLoading = useFirstLoadNotice(saved.isPending);
  const failed = saved.data === undefined && saved.errorUpdateCount > 0;
  const { email, isHidden } = useShownEmail(saved.data, failed && row.open);
  const [step, setStep] = useStep(email, row.open);
  const codeEnd = ended && ended.address === email?.waiting ? ended.codeEnd : null;
  useWaitingHash(email && row.open && email.waiting !== null);
  useFocusAfterReplacement(email, row.open, rowButton);
  if (isHidden) return null;

  async function save(next: RecoveryEmail) {
    await client.cancelQueries({ queryKey: query.queryKey });
    client.setQueryData(query.queryKey, next);
  }

  function close() {
    onClose();
    requestFocus(rowButton.current);
  }

  function finish(next: RecoveryEmail, title: string | null) {
    close();
    void save(next);
    if (title) toast.show({ tone: 'success', title });
  }

  async function loadAgain(button: HTMLButtonElement) {
    const { isSuccess } = await saved.refetch();
    const { activeElement, body } = document;
    if (isSuccess && (activeElement === button || activeElement === body)) requestFocus(rowButton.current);
  }

  let value: string | undefined;
  if (email) value = rowValue(email, codeEnd);
  else if (showLoading) value = 'Loading…';
  else if (failed) value = 'Couldn’t load';

  return (
    <SettingDisclosure
      {...row}
      icon={Mail}
      label="Recovery email"
      labelId={labelId}
      buttonRef={rowButton}
      value={value}
      valueIsProblem={failed && !showLoading}
    >
      {email && (
        <RecoveryEmailSteps
          username={username}
          email={email}
          step={step}
          onStep={setStep}
          busy={busy}
          onBusyChange={onBusyChange}
          codeEnd={codeEnd}
          nextCode={nextCode}
          onCodeEnd={(reason) => setEnded(reason && email.waiting ? { address: email.waiting, codeEnd: reason } : null)}
          onChangedElsewhere={(next) => void save(next)}
          onWaiting={async (address, codeMayBeNew) => {
            if (codeMayBeNew) setEnded(null);
            await save({ ...email, waiting: address });
            setStep({ name: 'saved-state', arrival: 'sent-code' });
          }}
          onClose={close}
          onConfirmed={(next) =>
            finish(next, email.verified === null ? 'Recovery email added' : 'Recovery email changed')
          }
          onCanceled={() => finish({ ...email, waiting: null }, email.verified === null ? null : 'Change canceled')}
          onRemoved={() => finish({ ...email, verified: null }, 'Recovery email removed')}
        />
      )}
      {!email && (
        <EmailNotLoaded
          failed={failed}
          showLoading={showLoading}
          isFetching={saved.isFetching}
          onRetry={(button) => void loadAgain(button)}
        />
      )}
    </SettingDisclosure>
  );
}

type EmailNotLoadedProps = {
  failed: boolean;
  showLoading: boolean;
  isFetching: boolean;
  onRetry: (button: HTMLButtonElement) => void;
};

function EmailNotLoaded({ failed, showLoading, isFetching, onRetry }: Readonly<EmailNotLoadedProps>) {
  if (!failed) {
    return (
      <div className="grid min-h-14 items-center">
        {showLoading && <LoadingStatus>Loading your recovery email…</LoadingStatus>}
      </div>
    );
  }
  return (
    <div className="flex justify-end pt-2">
      <FocusKeepingButton
        className={`${quietButton} max-sm:w-full`}
        unavailable={isFetching}
        onClick={(event) => onRetry(event.currentTarget)}
      >
        Try loading the email again
      </FocusKeepingButton>
      {showLoading && <LoadingStatus className="sr-only">Loading your recovery email…</LoadingStatus>}
    </div>
  );
}

type RecoveryEmailStepsProps = {
  username: string;
  email: RecoveryEmail;
  step: Step;
  onStep: (step: Step) => void;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  codeEnd: CodeEnd | null;
  nextCode: NextCode;
  onCodeEnd: (codeEnd: CodeEnd | null) => void;
  onChangedElsewhere: (email: RecoveryEmail) => void;
  onWaiting: (address: string, codeMayBeNew: boolean) => Promise<void>;
  onClose: () => void;
  onConfirmed: (email: RecoveryEmail) => void;
  onCanceled: () => void;
  onRemoved: () => void;
};

function RecoveryEmailSteps({
  username,
  email,
  step,
  onStep,
  busy,
  onBusyChange,
  codeEnd,
  nextCode,
  onCodeEnd,
  onChangedElsewhere,
  onWaiting,
  onClose,
  onConfirmed,
  onCanceled,
  onRemoved,
}: Readonly<RecoveryEmailStepsProps>) {
  const { verified, waiting } = email;

  if (step.name === 'removal') {
    return (
      <RecoveryEmailRemovalForm
        username={username}
        busy={busy}
        onBusyChange={onBusyChange}
        onKeep={onClose}
        onRemoved={onRemoved}
      />
    );
  }
  if (step.name === 'saved-state' && waiting !== null) {
    return (
      <RecoveryEmailCodeForm
        key={waiting}
        waitingAddress={waiting}
        verified={verified}
        arrival={step.arrival}
        codeEnd={codeEnd}
        nextCode={nextCode}
        onBusyChange={onBusyChange}
        onCodeEnd={onCodeEnd}
        onEdit={() => onStep({ name: 'address', addressToCorrect: waiting })}
        onClose={onClose}
        onConfirmed={onConfirmed}
        onCanceled={onCanceled}
        onChangedElsewhere={onChangedElsewhere}
      />
    );
  }
  if (step.name === 'address' || verified === null) {
    const { addressToCorrect, previousNotConfirmed } = step.name === 'address' ? step : {};
    const editing = addressToCorrect !== undefined && waiting !== null;
    return (
      <RecoveryEmailAddressForm
        key={String(previousNotConfirmed)}
        username={username}
        email={email}
        addressToCorrect={addressToCorrect}
        previousNotConfirmed={previousNotConfirmed}
        takesFocus={step.name === 'address'}
        backLabel={editing ? 'Back' : 'Cancel'}
        busy={busy}
        onBusyChange={onBusyChange}
        onBack={editing ? () => onStep({ name: 'saved-state', arrival: 'went-back' }) : onClose}
        onSent={(address) => {
          nextCode.pauseAfterSending();
          void onWaiting(address, true);
        }}
        onAlreadyWaiting={(address, limit) => {
          if (limit) nextCode.limitCodes(limit);
          void onWaiting(address, limit === null);
        }}
      />
    );
  }
  return (
    <SavedAddress
      canChange={email.available}
      onRemove={() => onStep({ name: 'removal' })}
      onChange={() => onStep({ name: 'address' })}
    />
  );
}

type SavedAddressProps = { canChange: boolean; onRemove: () => void; onChange: () => void };

/** The row above it already names the address. */
function SavedAddress({ canChange, onRemove, onChange }: Readonly<SavedAddressProps>) {
  return (
    <div className={`${settingColumns} @min-[34rem]:items-center @min-[34rem]:pt-2`}>
      <p className="text-label text-muted">
        {canChange
          ? 'We only email you about this account.'
          : 'We can’t send emails right now, so you can only remove it.'}
      </p>
      <InlineConfirmationActions className={settingActions} endAligned>
        <button type="button" className={destructiveChoiceButton} onClick={onRemove}>
          <Trash2 aria-hidden="true" className="size-5 shrink-0 @max-[12rem]:hidden" />
          Remove
        </button>
        {canChange && (
          <button type="button" className={quietButton} onClick={onChange}>
            Change
          </button>
        )}
      </InlineConfirmationActions>
    </div>
  );
}
