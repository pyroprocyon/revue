import { SegmentedChoice, segmentedControl, segmentedOption } from '../../../shared/ui/SegmentedChoice';
import { Download, Share } from 'lucide-react';
import { useCallback, useContext, useId, useRef, useState } from 'react';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { AccountGroup } from './AccountGroup';
import { installRevue, useInstallOffer } from './homeScreenInstall';
import { SettingDisclosure } from './SettingDisclosure';

type Phone = 'iPhone' | 'Android';

function phoneFromAgent(agent: string): Phone | undefined {
  if (/iPhone|iPod/.test(agent)) return 'iPhone';
  if (/Android/.test(agent)) return 'Android';
}

const steps = 'max-w-[51ch] list-decimal space-y-2 ps-5 marker:font-semibold marker:text-accent';

function PhoneInstructions({ phone }: Readonly<{ phone: Phone }>) {
  if (phone === 'iPhone') {
    return (
      <>
        <ol className={steps}>
          <li>
            Open Revue in Safari. Tap{' '}
            <strong className="inline-block">
              <Share aria-hidden="true" className="inline size-4 align-text-bottom" /> Share
            </strong>{' '}
            in the toolbar or page menu.
          </li>
          <li>
            Choose <strong>Add to Home Screen</strong>.
          </li>
          <li>
            If you see <strong>Open as Web App</strong>, leave it on. Tap <strong>Add</strong>.
          </li>
        </ol>
        <p className="text-muted">If Revue asks you to sign in when you open it, you’ll return to Today afterward.</p>
      </>
    );
  }
  return (
    <>
      <ol className={steps}>
        <li>
          Open Revue in Chrome. Tap the <strong>More</strong> (⋮) menu.
        </li>
        <li>
          Choose <strong>Install and create shortcut</strong> or <strong>Add to Home screen</strong>, then{' '}
          <strong>Install</strong> if offered.
        </li>
      </ol>
      <p className="text-muted">A shortcut may open in Chrome.</p>
    </>
  );
}

function installAction(browserCanInstall: boolean, open: boolean) {
  if (browserCanInstall) return 'Install';
  return open ? 'Close' : 'See how';
}

/** The page keeps this, because a new width moves the row to another part of the page and builds it again. */
export function useInstallSetup() {
  const [error, setError] = useState(false);
  const [selectedPhone, setSelectedPhone] = useState<Phone>();
  const removed = useRef<{ heldFocus: boolean; controls: HTMLElement[] }>(null);
  const requestFocus = useContext(FocusRequestContext);

  const rowButton = useCallback(
    (button: HTMLButtonElement) => {
      const { heldFocus = false, controls = [] } = removed.current ?? {};
      removed.current = null;
      if (heldFocus && document.activeElement === document.body) requestFocus(button);
      // A paused page holds no focus, but it may be waiting to give it back to a control that is gone now.
      else controls.forEach((control) => requestFocus(button, control));
      return () => {
        const row = button.closest('section');
        removed.current = {
          heldFocus: row?.contains(document.activeElement) ?? false,
          controls: [...(row?.querySelectorAll('button') ?? [])],
        };
      };
    },
    [requestFocus],
  );
  return { error, setError, selectedPhone, setSelectedPhone, rowButton };
}

type InstallRevueProps = {
  setup: ReturnType<typeof useInstallSetup>;
  /** The page's preferences card already holds the row. Otherwise the row brings its own card. */
  inCard: boolean;
  open: boolean;
  unavailable: boolean;
  onOpenChange: (open: boolean) => void;
};

export function InstallRevue({ setup, inCard, open, unavailable, onOpenChange }: Readonly<InstallRevueProps>) {
  const labelId = useId();
  const offer = useInstallOffer();
  const { error, setError, selectedPhone, setSelectedPhone, rowButton } = setup;
  const detectedPhone = phoneFromAgent(navigator.userAgent);
  const phone = detectedPhone ?? selectedPhone;
  const standalone =
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone;
  const phoneChoice = useRef<HTMLFieldSetElement>(null);
  useActionFrame(phoneChoice, open && !offer && !detectedPhone);

  if (offer === 'installed' || standalone) return null;

  async function openSetup() {
    if (!offer) {
      onOpenChange(!open);
      return;
    }
    onOpenChange(false);
    setError(false);
    try {
      await installRevue();
    } catch {
      setError(true);
      onOpenChange(true);
    }
  }

  const visibility = !offer && !error ? 'lg:pointer-fine:hidden' : '';
  const row = (
    <SettingDisclosure
      icon={Download}
      label="Install Revue"
      labelId={labelId}
      buttonRef={rowButton}
      open={offer ? undefined : open}
      unavailable={unavailable || offer === 'prompting'}
      onPress={() => void openSetup()}
      className={inCard ? visibility : ''}
      action={installAction(offer !== null, open)}
    >
      <div className="space-y-3 text-label">
        {error && (
          <output className="block">
            <InlineWarning>The installer couldn’t open. You can use the browser menu instead.</InlineWarning>
          </output>
        )}
        {!detectedPhone && (
          <>
            <p>Choose your phone for setup instructions.</p>
            <fieldset
              ref={phoneChoice}
              className={`${segmentedControl} grid max-w-80 grid-cols-[repeat(auto-fit,minmax(min(100%,6rem),1fr))]`}
              aria-label="Phone instructions"
            >
              {(['iPhone', 'Android'] as const).map((option) => (
                <SegmentedChoice
                  key={option}
                  selected={option === phone}
                  onClick={() => setSelectedPhone(option)}
                  className={`pressable ${segmentedOption}`}
                >
                  {option}
                </SegmentedChoice>
              ))}
            </fieldset>
          </>
        )}
        {phone && <PhoneInstructions phone={phone} />}
      </div>
    </SettingDisclosure>
  );
  if (inCard) return row;
  return (
    <AccountGroup title="On your phone" className={visibility}>
      {row}
    </AccountGroup>
  );
}
