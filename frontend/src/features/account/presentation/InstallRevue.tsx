import './install.css';
import { SegmentedChoice, segmentedControl, segmentedOption } from '../../../shared/ui/SegmentedChoice';
import { ChevronDown, Download, Share } from 'lucide-react';
import { useRef, useState } from 'react';
import { InlineWarning } from '../../../shared/ui/InlineWarning';
import { useActionFrame } from '../../../shared/ui/useActionFrame';
import { installRevue, useInstallOffer } from './homeScreenInstall';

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

export function InstallRevue() {
  const offer = useInstallOffer();
  const [open, setOpen] = useState(false);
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
      setOpen(!open);
      return;
    }
    setOpen(false);
    setError(false);
    try {
      await installRevue();
    } catch {
      setError(true);
      setOpen(true);
    }
  }

  return (
    <div
      className={`help-install-card @container/help mt-3 rounded-control border text-accent ${!offer && !error ? 'lg:pointer-fine:hidden' : ''}`}
    >
      <button
        type="button"
        onClick={() => void openSetup()}
        aria-expanded={offer ? undefined : open}
        aria-disabled={offer === 'prompting'}
        className="help-directory-row pressable"
      >
        <Download
          aria-hidden="true"
          className="size-9 shrink-0 rounded-inset bg-accent-soft p-2 @max-[16rem]/help:hidden"
        />
        <span className="flex-1">Install Revue</span>
        {!offer && <ChevronDown aria-hidden="true" className={`size-4 shrink-0 ${open ? 'rotate-180' : ''}`} />}
      </button>
      {open && !offer && (
        <div className="help-install-steps mt-1.5 space-y-3 rounded-control border bg-surface p-3 text-label text-ink @max-[16rem]/help:p-2">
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
      )}
    </div>
  );
}
