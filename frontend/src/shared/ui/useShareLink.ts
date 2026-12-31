import { useEffect, useRef, useState } from 'react';

const CONFIRMATION_MS = 2000;

/** Safari lets a tap write to the clipboard only when the write starts during the tap, so it takes the pending link. */
async function writeText(link: string | Promise<string>) {
  if (typeof link === 'string') return navigator.clipboard.writeText(link);
  const text = link.then((address) => new Blob([address], { type: 'text/plain' }));
  // Without a clipboard, nothing below would handle a link that failed.
  text.catch(() => undefined);
  // oxlint-disable-next-line revue/browser-support -- An older browser shows the link to copy by hand instead.
  return navigator.clipboard.write([new ClipboardItem({ 'text/plain': text })]);
}

/** Sends a link through the browser's share sheet or the clipboard. The same tap can also make the link. */
export function useShareLink(title: string) {
  const [failedLink, setFailedLink] = useState<string>();
  const [copied, setCopied] = useState(false);
  const copying = useRef(false);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), CONFIRMATION_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy(link: string | Promise<string>) {
    if (copying.current) return;
    copying.current = true;
    try {
      await writeText(link);
      setCopied(true);
      setFailedLink(undefined);
    } catch {
      // The clipboard is missing outside HTTPS and can be blocked by the browser.
      setCopied(false);
      setFailedLink(await Promise.resolve(link).catch(() => undefined));
    } finally {
      copying.current = false;
    }
  }

  async function share(link: string) {
    try {
      // oxlint-disable-next-line revue/browser-support -- Share appears only when canShare found navigator.share.
      await navigator.share({ title, url: link });
    } catch {
      // Closing the share sheet also rejects. Nothing to report: Copy link is still there.
    }
  }

  const failure = failedLink && `Couldn’t copy the link. Here it is: ${failedLink}`;
  return {
    canShare: typeof navigator.share === 'function',
    copied,
    failed: failure !== undefined,
    message: copied ? 'Link copied.' : (failure ?? ''),
    copy,
    share,
  };
}
