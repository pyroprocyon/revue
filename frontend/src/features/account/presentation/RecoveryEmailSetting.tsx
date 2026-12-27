import { Mail, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { ACCOUNT_PATH } from '../../../shared/navigation/paths';
import {
  accentSecondaryButton,
  confirmationChoiceButton,
  destructiveChoiceButton,
} from '../../../shared/ui/buttonStyles';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { toast } from '../../../shared/ui/toast';
import type { RecoveryEmail } from '../application/account';
import { RecoveryEmailAddressForm } from './RecoveryEmailAddressForm';
import { RecoveryEmailCodeForm, type CodeEnd } from './RecoveryEmailCodeForm';
import { RecoveryEmailRemovalForm } from './RecoveryEmailRemovalForm';
import { SettingDisclosure } from './SettingDisclosure';
import { settingActions, settingColumns, settingForm } from './settingLayout';
import type { RecoveryEmailEntry } from './useRecoveryEmailEntry';
import type { RecoveryEmailSteps } from './useRecoveryEmailSteps';

const quietButton = `${accentSecondaryButton} ${confirmationChoiceButton}`;

type RecoveryEmailSettingProps = {
  username: string;
  entry: RecoveryEmailEntry;
  busy: boolean;
  onBusyChange: (busy: boolean) => void;
  open: boolean;
  unavailable: boolean;
  onPress: () => void;
  onClose: () => void;
};

export function RecoveryEmailSetting({
  username,
  entry,
  busy,
  onBusyChange,
  open,
  unavailable,
  onPress,
  onClose,
}: Readonly<RecoveryEmailSettingProps>) {
  const labelId = useId();
  const { email, steps } = entry;

  function close() {
    onClose();
    entry.focusButton();
  }

  function finish(next: RecoveryEmail, title: string | null) {
    close();
    entry.saveAndKeepFocus(next);
    if (title) toast.show({ tone: 'success', title });
  }

  if (!email) {
    const failed = entry.loadFailed && !entry.isLoading;
    return (
      <SettingDisclosure
        icon={Mail}
        label="Recovery email"
        labelId={labelId}
        buttonRef={entry.button}
        value={failed ? 'Couldn’t load' : 'Loading…'}
        valueIsProblem={failed}
        action={failed ? 'Try again' : undefined}
        unavailable={unavailable || entry.isFetching}
        onPress={entry.loadAgain}
      />
    );
  }
  const words = entry.place === 'notice' ? noticeWords(email, steps.codeEnd) : rowWords(email, steps.codeEnd);
  const showsSavedAddress = steps.step.name === 'saved-state' && email.verified !== null && email.waiting === null;
  return (
    <SettingDisclosure
      icon={Mail}
      label={words.label}
      labelId={labelId}
      buttonRef={entry.button}
      value={words.value}
      action={open ? showsSavedAddress && 'Close' : words.action}
      actionStyle={entry.place === 'notice' ? 'pill' : 'word'}
      open={open}
      unavailable={unavailable}
      onPress={onPress}
    >
      <RecoveryEmailSteps
        username={username}
        email={email}
        steps={steps}
        busy={busy}
        onBusyChange={onBusyChange}
        onChangedElsewhere={entry.save}
        onClose={close}
        onConfirmed={(next) =>
          finish(next, email.verified === null ? 'Recovery email added' : 'Recovery email changed')
        }
        onCanceled={() => finish({ ...email, waiting: null }, email.verified === null ? null : 'Change canceled')}
        onRemoved={() => finish({ ...email, verified: null }, 'Recovery email removed')}
      />
    </SettingDisclosure>
  );
}

function noticeWords(email: RecoveryEmail, codeEnd: CodeEnd | null) {
  if (email.waiting === null) {
    return { label: 'Add a recovery email', value: 'You’ll need it to reset a forgotten password.', action: 'Add' };
  }
  const label = 'Finish adding your email';
  return codeEnd
    ? { label, value: 'It isn’t confirmed yet.', action: 'Finish' }
    : { label, value: 'Enter the code we sent you.', action: 'Enter code' };
}

function rowWords(email: RecoveryEmail, codeEnd: CodeEnd | null) {
  const label = 'Recovery email';
  if (email.waiting !== null) {
    return codeEnd
      ? { label, value: 'Not confirmed', action: 'Finish' }
      : { label, value: 'Waiting for your code', action: 'Enter code' };
  }
  return email.verified === null
    ? { label, value: 'Not added', action: 'Add' }
    : { label, value: email.verified, action: 'Edit' };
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
