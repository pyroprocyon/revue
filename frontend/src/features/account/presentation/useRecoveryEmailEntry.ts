import { useContext, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router';
import { RECOVERY_EMAIL_HASH } from '../../../shared/navigation/paths';
import { FocusRequestContext } from '../../../shared/ui/FocusRequestContext';
import { useFirstLoadNotice } from '../../../shared/ui/useFirstLoadNotice';
import type { RecoveryEmail } from '../application/account';
import { useRecoveryEmailSteps, useSavedRecoveryEmail } from './useRecoveryEmailSteps';

const LONGEST_WAIT_FOR_PLACE_MS = 1000;

/**
 * Adds `#recovery-email` to the page's address while the open row waits for a code. A phone can reload the page while
 * the learner reads their mail, and Account then opens the row again.
 */
function useWaitingHash(waitsForCode: boolean | undefined) {
  const { search, hash, state } = useLocation();
  const navigate = useNavigate();
  const isMarked = hash === RECOVERY_EMAIL_HASH;

  useEffect(() => {
    if (waitsForCode === undefined || waitsForCode === isMarked) return;
    void navigate({ search, hash: waitsForCode ? RECOVERY_EMAIL_HASH : '' }, { replace: true, state });
  }, [waitsForCode, isMarked, navigate, search, state]);
}

function useShownEmail(saved: RecoveryEmail | undefined, loadFailed: boolean) {
  const [wasOffered, setWasOffered] = useState(false);
  const [emailWasOn, setEmailWasOn] = useState(false);
  // No code can be checked while email is off, so only a learner who saw it on keeps the waiting address in view.
  const email = saved && !emailWasOn ? { ...saved, waiting: null } : saved;
  const isUseful = email !== undefined && (email.available || email.verified !== null);

  if (email?.available && !emailWasOn) setEmailWasOn(true);
  // Once offered, the row stays for this visit, so it can't disappear under the learner.
  if ((isUseful || loadFailed) && !wasOffered) setWasOffered(true);
  return { email, isHidden: email !== undefined && !isUseful && !wasOffered };
}

/**
 * An account without a confirmed email gets a notice beside the username. The notice becomes a row once an email is
 * confirmed, and that row stays for the rest of the visit, so nothing above the learner's place on the page moves.
 */
function usePlace(email: RecoveryEmail | undefined, isPending: boolean, loadFailed: boolean) {
  const [isRow, setIsRow] = useState(false);
  const waitedLong = useFirstLoadNotice(isPending, LONGEST_WAIT_FOR_PLACE_MS);
  const belongsInRow = email ? email.verified !== null : loadFailed || waitedLong;
  if (belongsInRow && !isRow) setIsRow(true);
  if (isRow) return 'row';
  return email ? 'notice' : 'unknown';
}

/** Another tab can replace the form that holds the focus, and confirming moves the setting to its row. */
function useFocusAfterReplacement(
  email: RecoveryEmail | undefined,
  open: boolean,
  save: (email: RecoveryEmail) => Promise<void>,
) {
  const button = useRef<HTMLButtonElement>(null);
  const requestFocus = useContext(FocusRequestContext);
  const keepsFocusAfterSave = useRef(false);
  const addresses = email && `${email.verified} ${email.waiting}`;
  const lastAddresses = useRef(addresses);

  useEffect(() => {
    const wereShown = lastAddresses.current;
    lastAddresses.current = addresses;
    const wasInUse = open || keepsFocusAfterSave.current;
    if (wereShown === undefined || wereShown === addresses || !wasInUse) return;
    keepsFocusAfterSave.current = false;
    if (document.activeElement !== document.body) return;
    requestFocus(button.current);
    button.current?.closest('section')?.scrollIntoView({ block: 'nearest' });
  }, [addresses, open, requestFocus]);

  return {
    button,
    focusButton: () => requestFocus(button.current),
    saveAndKeepFocus: (next: RecoveryEmail) => {
      keepsFocusAfterSave.current = true;
      void save(next);
    },
  };
}

export function useRecoveryEmailEntry(username: string, open: boolean) {
  const { saved, save } = useSavedRecoveryEmail(username);
  // The count also remembers a failure from an earlier visit, so only the words use it.
  const loadFailed = saved.data === undefined && saved.errorUpdateCount > 0;
  const { email, isHidden } = useShownEmail(saved.data, saved.isLoadingError);
  const steps = useRecoveryEmailSteps(email, save, open);
  useWaitingHash(email && open && email.waiting !== null);
  const place = usePlace(email, saved.isPending, saved.isLoadingError);
  const focus = useFocusAfterReplacement(email, open, save);
  return {
    email,
    place: isHidden ? 'hidden' : place,
    steps,
    save: (next: RecoveryEmail) => void save(next),
    ...focus,
    loadFailed,
    isLoading: useFirstLoadNotice(saved.isPending),
    isFetching: saved.isFetching,
    loadAgain: () => void saved.refetch(),
  } as const;
}

export type RecoveryEmailEntry = ReturnType<typeof useRecoveryEmailEntry>;
