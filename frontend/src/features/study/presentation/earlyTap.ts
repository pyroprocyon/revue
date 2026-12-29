import { createContext, useContext, useEffect, useRef, useState, type MouseEvent } from 'react';
import { useNavigate } from 'react-router';
import { UnconfirmedAccountContext } from '../../../shared/navigation/UnconfirmedAccountContext';

const NEEDS_ACCOUNT = 'a, .today-path-exam, .today-status button';

/** The address of the link tapped before the account check ended, so that link can say it is opening. */
export const OpeningContext = createContext<string | null>(null);

export function useOpening(path: string) {
  return useContext(OpeningContext) === path;
}

/**
 * Keeps the last tap on Today until the server confirms the account, then does what it asked. A tap after a failed
 * check also checks again. An answer about one exam can't reach another, because a question's buttons leave the page
 * with its exam.
 */
export function useEarlyTap() {
  const account = useContext(UnconfirmedAccountContext);
  const navigate = useNavigate();
  const tapped = useRef<{ path: string | null; control: HTMLElement } | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const confirmed = account === null;

  useEffect(() => {
    const tap = tapped.current;
    if (!confirmed || !tap) return;
    tapped.current = null;
    if (tap.path !== null) void navigate(tap.path);
    else if (tap.control.isConnected) tap.control.click();
  }, [confirmed, navigate]);

  function keepTap(event: MouseEvent<HTMLElement>) {
    if (!account || !(event.target instanceof Element)) return;
    const control = event.target.closest<HTMLElement>(NEEDS_ACCOUNT);
    if (!control) return;
    const path = control.getAttribute('href');
    if (path !== null && opensElsewhere(event)) return;
    event.preventDefault();
    event.stopPropagation();
    tapped.current = { path, control };
    setOpening(path);
    if (account.failed) account.checkAgain();
  }

  return { opening, keepTap };
}

function opensElsewhere({ ctrlKey, metaKey, shiftKey, altKey }: MouseEvent) {
  return ctrlKey || metaKey || shiftKey || altKey;
}
