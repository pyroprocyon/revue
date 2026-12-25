import { useEffect, useState } from 'react';

const NOTICE_DELAY_MS = 300;

export function useFirstLoadNotice(pending: boolean, delayMs = NOTICE_DELAY_MS) {
  const [noticeVisible, setNoticeVisible] = useState(false);
  if (!pending && noticeVisible) setNoticeVisible(false);

  useEffect(() => {
    if (!pending) return;
    const timer = window.setTimeout(() => setNoticeVisible(true), delayMs);
    return () => window.clearTimeout(timer);
  }, [pending, delayMs]);

  return pending && noticeVisible;
}
