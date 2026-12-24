import { CircleAlert, ShieldCheck } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode, type Ref } from 'react';
import { indigoGlassButton } from '../../../shared/ui/buttonStyles';
import { CloseButton } from '../../../shared/ui/CloseButton';
import { DeckActionModal } from '../../../shared/ui/DeckActionModal';
import { FocusKeepingButton } from '../../../shared/ui/FocusKeepingButton';
import { SupportLink } from '../../../shared/ui/SupportLink';
import type { SignupCheckSheet as Sheet, SignupCheckTrouble } from '../application/signupCheck';

const TROUBLE_TITLES: Record<SignupCheckTrouble, string> = {
  slow: 'The security check is taking too long',
  blocked: 'The security check didn’t load',
  ready: 'The security check is ready',
  refused: 'The security check didn’t pass',
  unavailable: 'We can’t check new accounts right now',
  unsupported: 'This browser can’t run the security check',
};

type SignupCheckSheetProps = Readonly<{
  sheet: Sheet;
  boxRef: Ref<HTMLDivElement>;
  compactBox: boolean;
  busy: boolean;
  focusOpener: () => void;
  formId: string;
  onClose: () => void;
}>;

/** The browser can't return focus to the button that opened the sheet, because it was disabled at that moment. */
function useReturnedFocus(open: boolean, busy: boolean, focusOpener: () => void) {
  const closing = useRef(false);
  useEffect(() => {
    if (open) closing.current = true;
    if (open || busy || !closing.current) return;
    closing.current = false;
    if (document.activeElement === document.body) focusOpener();
  }, [open, busy, focusOpener]);
}

export function SignupCheckSheet({
  sheet,
  boxRef,
  compactBox,
  busy,
  focusOpener,
  formId,
  onClose,
}: SignupCheckSheetProps) {
  const titleId = useId();
  const textId = useId();
  const { content, open, press } = sheet;
  useReturnedFocus(open, busy, focusOpener);
  const trouble = content === 'box' ? null : content;
  const alarming = trouble !== null && trouble !== 'ready';
  const Icon = alarming ? CircleAlert : ShieldCheck;
  return (
    <DeckActionModal
      open={open}
      headingId={titleId}
      descriptionId={textId}
      view={`security-${trouble ? 'problem' : 'check'}-${press}`}
      onBack={onClose}
      onCloseGesture={onClose}
    >
      <div className="flex items-start justify-between gap-3">
        <h2
          id={titleId}
          tabIndex={-1}
          data-deck-dialog-focus=""
          className={`mt-2 flex min-w-0 items-start gap-2 text-body font-bold outline-none ${alarming ? 'text-destructive' : ''}`}
        >
          <Icon aria-hidden="true" className="mt-0.5 size-[min(1.25rem,20px)] shrink-0" />
          <span className="min-w-0">{trouble ? TROUBLE_TITLES[trouble] : 'Quick security check'}</span>
        </h2>
        <CloseButton label="Close" onClick={onClose} />
      </div>
      <div id={textId} className="mt-1 grid gap-2 text-label text-muted">
        {trouble ? <TroubleText trouble={trouble} /> : <p>Check the box, and we’ll create your account.</p>}
      </div>
      <output className="sr-only">{trouble === 'ready' && TROUBLE_TITLES.ready}</output>
      <div
        ref={boxRef}
        hidden={trouble !== null}
        className={compactBox ? 'mx-auto mt-4 min-h-[140px] w-[150px]' : 'mt-4 min-h-[65px]'}
      />
      {trouble && trouble !== 'unsupported' && (
        <FocusKeepingButton
          className={`${indigoGlassButton} mt-4 w-full`}
          type="submit"
          form={formId}
          unavailable={busy}
        >
          {busy ? 'Please wait…' : 'Try again'}
        </FocusKeepingButton>
      )}
    </DeckActionModal>
  );
}

function TroubleText({ trouble }: Readonly<{ trouble: SignupCheckTrouble }>): ReactNode {
  const stuck = trouble === 'slow' || trouble === 'blocked';
  return (
    <>
      {stuck && (
        <>
          <p>We can’t create your account yet. Check your connection, or keep this page open a little longer.</p>
          <p>Inside Messenger or another app? Open revuetayo.com in Chrome or Safari.</p>
        </>
      )}
      {trouble === 'refused' && <p>Try again, or use another browser or connection.</p>}
      {trouble === 'unavailable' && <p>Your account wasn’t created. Try again in a minute.</p>}
      {trouble === 'unsupported' ? (
        <p>Open revuetayo.com in an updated Chrome or Safari.</p>
      ) : (
        <p>Your entries are still here.</p>
      )}
      {(stuck || trouble === 'unsupported') && (
        <p>
          Still stuck? <SupportLink>Contact support</SupportLink>
        </p>
      )}
    </>
  );
}
