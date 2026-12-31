import { Check, Link2, Share2 } from 'lucide-react';
import { indigoGlassOutlineButton, pairedButton } from './buttonStyles';
import { useShareLink } from './useShareLink';

type ShareLinksProps = {
  title: string;
  path: string;
};

/**
 * Share and Copy link for a public page. The link carries nothing about the visitor. Share opens
 * the native share sheet when the browser supports it. Copy link always appears.
 */
export function ShareLinks({ title, path }: Readonly<ShareLinksProps>) {
  const { canShare, copied, failed, message, copy, share } = useShareLink(title);
  const link = new URL(path, window.location.origin).href;
  const CopyIcon = copied ? Check : Link2;

  return (
    <div className="min-w-0" data-native-share={canShare || undefined}>
      <div className="companion-action-group flex flex-wrap gap-2">
        {canShare && (
          <button
            type="button"
            onClick={() => void share(link)}
            className={`${pairedButton} ${indigoGlassOutlineButton}`}
          >
            <Share2 aria-hidden="true" size={20} className="shrink-0" />
            Share
          </button>
        )}
        <button
          type="button"
          onClick={() => void copy(link)}
          aria-label={copied ? 'Copied. Copy link again' : undefined}
          className={`${pairedButton} ${indigoGlassOutlineButton}`}
        >
          <CopyIcon aria-hidden="true" size={20} className="shrink-0" />
          {copied ? 'Copied' : 'Copy link'}
        </button>
      </div>
      <output className={failed ? 'mt-2 block wrap-anywhere text-label text-muted' : 'sr-only'}>{message}</output>
    </div>
  );
}
