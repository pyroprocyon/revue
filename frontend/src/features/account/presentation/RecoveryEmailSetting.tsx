import { Mail, Trash2 } from 'lucide-react';
import { useContext, useEffect, useId, useRef, useState, type RefObject } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { ACCOUNT_PATH, RECOVERY_EMAIL_HASH } from '../../../shared/navigation/paths';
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
import { RecoveryEmailAddressForm } from './RecoveryEmailAddressForm';
import { RecoveryEmailCodeForm, type CodeEnd } from './RecoveryEmailCodeForm';
import { RecoveryEmailRemovalForm } from './RecoveryEmailRemovalForm';
import { SettingDisclosure } from './SettingDisclosure';
import { settingActions, settingColumns, settingForm } from './settingLayout';
import { useRecoveryEmailSteps, useSavedRecoveryEmail, type RecoveryEmailSteps } from './useRecoveryEmailSteps';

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
  const { saved, save } = useSavedRecoveryEmail(username);
  const labelId = useId();
  const rowButton = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const showLoading = useFirstLoadNotice(saved.isPending);
  const failed = saved.data === undefined && saved.errorUpdateCount > 0;
  const { email, isHidden } = useShownEmail(saved.data, failed && row.open);
  const steps = useRecoveryEmailSteps(email, save, row.open);
  useWaitingHash(email && row.open && email.waiting !== null);
  useFocusAfterReplacement(email, row.open, rowButton);
  if (isHidden) return null;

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
  if (email) value = rowValue(email, steps.codeEnd);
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
          steps={steps}
          busy={busy}
          onBusyChange={onBusyChange}
          onChangedElsewhere={(next) => void save(next)}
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
  steps: RecoveryEmailSteps;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  onChangedElsewhere: (email: RecoveryEmail) => void;
  onClose: () => void;
  onConfirmed: (email: RecoveryEmail) => void;
  onCanceled: () => void;
  onRemoved: () => void;
};

function RecoveryEmailSteps({
  username,
  email,
  steps,
  busy,
  onBusyChange,
  onChangedElsewhere,
  onClose,
  onConfirmed,
  onCanceled,
  onRemoved,
}: Readonly<RecoveryEmailStepsProps>) {
  const { verified, waiting } = email;
  const { step } = steps;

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
        networkLimitOnArrival={step.networkLimit}
        codeEnd={steps.codeEnd}
        nextCode={steps.nextCode}
        onBusyChange={onBusyChange}
        onCodeEnd={steps.endCode}
        onEdit={steps.editAddress}
        exit={{ kind: 'cancel', onClose, onCanceled }}
        pathAfterSignIn={ACCOUNT_PATH}
        className={settingForm}
        onConfirmed={onConfirmed}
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
        onBack={editing ? steps.goBackToCode : onClose}
        onSent={steps.codeSent}
        onAlreadyWaiting={steps.alreadyWaiting}
      />
    );
  }
  return (
    <SavedAddress
      canChange={email.available}
      onRemove={() => steps.setStep({ name: 'removal' })}
      onChange={() => steps.setStep({ name: 'address' })}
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
