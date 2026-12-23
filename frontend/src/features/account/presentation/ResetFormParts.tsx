import type { ReactNode, Ref } from 'react';
import {
  confirmationChoiceButton,
  indigoGlassButton,
  keepChoiceButton,
  textLinkTarget,
} from '../../../shared/ui/buttonStyles';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { InlineConfirmationActions } from '../../../shared/ui/InlineConfirmation';
import { SupportLink } from '../../../shared/ui/SupportLink';

type ResetActionsProps = {
  backRef: Ref<HTMLButtonElement>;
  busy: boolean;
  mainUnavailable: boolean;
  onBack: () => void;
  label: string;
};

export function ResetActions({ backRef, busy, mainUnavailable, onBack, label }: Readonly<ResetActionsProps>) {
  return (
    <InlineConfirmationActions endAligned>
      <FocusKeepingButton ref={backRef} className={keepChoiceButton} unavailable={busy} onClick={onBack}>
        Back
      </FocusKeepingButton>
      <FocusKeepingButton
        type="submit"
        data-kept-with-field
        className={`${indigoGlassButton} ${confirmationChoiceButton}`}
        unavailable={busy || mainUnavailable}
      >
        {label}
      </FocusKeepingButton>
    </InlineConfirmationActions>
  );
}

export function ResetSupport({ question, children }: Readonly<{ question: string; children?: ReactNode }>) {
  return (
    <div className="mt-4 grid justify-items-center border-t border-line pt-1 text-center text-label text-muted">
      {children}
      <div className="flex flex-wrap items-center justify-center gap-x-2">
        <span>{question}</span>
        <SupportLink className={textLinkTarget}>Contact support</SupportLink>
      </div>
    </div>
  );
}
