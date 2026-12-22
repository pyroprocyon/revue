import { SegmentedChoice, segmentedControl, segmentedOption } from '../../../shared/ui/SegmentedChoice';
import { Download, Share } from 'lucide-react';
import { useId, useRef, useState } from 'react';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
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

type InstallRevueProps = { open: boolean; unavailable: boolean; onOpenChange: (open: boolean) => void };

export function InstallRevue({ open, unavailable, onOpenChange }: Readonly<InstallRevueProps>) {
  const labelId = useId();
  const offer = useInstallOffer();
  const [error, setError] = useState(false);
  const detectedPhone = phoneFromAgent(navigator.userAgent);
  const [selectedPhone, setSelectedPhone] = useState<Phone>();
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

  return (
    <SettingDisclosure
      icon={Download}
      label="Install Revue"
      labelId={labelId}
      open={offer ? undefined : open}
      unavailable={unavailable || offer === 'prompting'}
      onPress={() => void openSetup()}
      className={!offer && !error ? 'lg:pointer-fine:hidden' : ''}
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
}
