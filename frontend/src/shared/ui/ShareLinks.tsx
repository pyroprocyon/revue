import { Check, Link2, Share2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { indigoGlassOutlineSurface, pillPaddingY, savedSetGlassOutlineSurface } from './buttonStyles';

const shareButton = `pressable inline-flex min-h-target min-w-0 max-w-full flex-[1_1_7rem] items-center justify-center gap-2 rounded-full border px-3 ${pillPaddingY} text-center text-support font-semibold wrap-anywhere`;
const copiedStyle = `${savedSetGlassOutlineSurface} [--glass-outline-strength:82%] focus-visible:outline-saved-set`;
const CONFIRMATION_MS = 2000;

type ShareLinksProps = {
  title: string;
  path: string;
};

type CopyResult = { copied: boolean };

/**
 * Share and Copy link for a public page. The link carries nothing about the visitor. Share opens
 * the native share sheet when the browser supports it. Copy link always appears.
 */
export function ShareLinks({ title, path }: Readonly<ShareLinksProps>) {
  const [copyResult, setCopyResult] = useState<CopyResult>();
  const copying = useRef(false);
  const link = new URL(path, window.location.origin).href;
  const canShare = typeof navigator.share === 'function';
  const copied = copyResult?.copied === true;
  const failed = copyResult?.copied === false;
  const CopyIcon = copied ? Check : Link2;

  useEffect(() => {
    if (!copyResult?.copied) return;
    const timer = window.setTimeout(() => setCopyResult(undefined), CONFIRMATION_MS);
    return () => window.clearTimeout(timer);
  }, [copyResult]);

  async function copyLink() {
    if (copying.current) return;
    copying.current = true;
    try {
      await navigator.clipboard.writeText(link);
      setCopyResult({ copied: true });
    } catch {
      // The clipboard is missing outside HTTPS and can be blocked by the browser.
      setCopyResult({ copied: false });
    } finally {
      copying.current = false;
    }
  }

  async function share() {
    try {
      // oxlint-disable-next-line revue/browser-support -- Share appears only when canShare found navigator.share.
      await navigator.share({ title, url: link });
    } catch {
      // Closing the share sheet also rejects. Nothing to report: Copy link is still there.
    }
  }

  return (
    <div className="min-w-0" data-native-share={canShare || undefined}>
      <div className="companion-action-group flex flex-wrap gap-2">
        {canShare && (
          <button type="button" onClick={() => void share()} className={`${shareButton} ${indigoGlassOutlineSurface}`}>
            <Share2 aria-hidden="true" size={20} strokeWidth={2} className="shrink-0" />
            Share
          </button>
        )}
        <button
          type="button"
          onClick={() => void copyLink()}
          aria-label={copied ? 'Copied. Copy link again' : undefined}
          data-copy-feedback={copied || undefined}
          className={`${shareButton} ${copied ? copiedStyle : indigoGlassOutlineSurface}`}
        >
          <CopyIcon aria-hidden="true" size={20} strokeWidth={2} className="shrink-0" />
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <output className={failed ? 'mt-2 block wrap-anywhere text-support text-muted' : 'sr-only'}>
        {copyMessage(copyResult, link)}
      </output>
    </div>
  );
}

function copyMessage(result: CopyResult | undefined, link: string): string {
  if (!result) return '';
  if (result.copied) return 'Link copied.';
  return `Couldn't copy the link. Here it is: ${link}`;
}
