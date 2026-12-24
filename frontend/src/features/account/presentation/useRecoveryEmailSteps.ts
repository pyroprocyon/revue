import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { isNetworkLimit, type NetworkLimit, type RecoveryEmail, type SendLimit } from '../application/account';
import { recoveryEmailQuery } from '../application/recoveryEmailQuery';
import { useAccountGateway } from './AccountProvider';
import type { CodeEnd } from './RecoveryEmailCodeForm';
import { useNextCode } from './useNextCode';

/** The saved state decides the form, unless the learner chose to enter an address or to remove one. */
type Step =
  | { name: 'saved-state'; arrival: 'opened' | 'sent-code' | 'went-back'; networkLimit?: NetworkLimit }
  | { name: 'address'; addressToCorrect?: string; previousNotConfirmed?: boolean }
  | { name: 'removal' };

const JUST_OPENED: Step = { name: 'saved-state', arrival: 'opened' };

export function useSavedRecoveryEmail(username: string, options: { refetchOnMount?: boolean } = {}) {
  const client = useQueryClient();
  const query = recoveryEmailQuery(useAccountGateway(), username);
  const saved = useQuery({ ...query, ...options });

  async function save(next: RecoveryEmail) {
    await client.cancelQueries({ queryKey: query.queryKey });
    client.setQueryData(query.queryKey, next);
  }

  return { saved, save };
}

function useStep(email: RecoveryEmail | undefined, open: boolean) {
  const waiting = email?.waiting ?? null;
  const [step, setStep] = useState(JUST_OPENED);
  const [lastWaiting, setLastWaiting] = useState(waiting);

  if (!open && step !== JUST_OPENED) setStep(JUST_OPENED);
  if (waiting !== lastWaiting) {
    setLastWaiting(waiting);
    // A password change or another tab can end the address while its code is on screen.
    const endedOnScreen = open && step.name === 'saved-state' && waiting === null && email?.verified !== lastWaiting;
    if (endedOnScreen) setStep({ name: 'address', previousNotConfirmed: true });
  }
  return [step, setStep] as const;
}

export function useRecoveryEmailSteps(
  email: RecoveryEmail | undefined,
  save: (email: RecoveryEmail) => Promise<void>,
  open = true,
) {
  const [step, setStep] = useStep(email, open);
  const [ended, setEnded] = useState<{ address: string; codeEnd: CodeEnd } | null>(null);
  const nextCode = useNextCode();
  const waiting = email?.waiting ?? null;

  async function showCodeStep(address: string, codeMayBeNew: boolean, networkLimit?: NetworkLimit) {
    if (!email) return;
    if (codeMayBeNew) setEnded(null);
    await save({ ...email, waiting: address });
    setStep({ name: 'saved-state', arrival: 'sent-code', networkLimit });
  }

  return {
    step,
    setStep,
    nextCode,
    codeEnd: ended?.address === waiting ? ended.codeEnd : null,
    endCode: (codeEnd: CodeEnd | null) => setEnded(codeEnd && waiting ? { address: waiting, codeEnd } : null),
    editAddress: () => setStep({ name: 'address', addressToCorrect: waiting ?? undefined }),
    goBackToCode: () => setStep({ name: 'saved-state', arrival: 'went-back' }),
    codeSent: (address: string) => {
      nextCode.pauseAfterSending();
      void showCodeStep(address, true);
    },
    alreadyWaiting: (address: string, limit: SendLimit | null) => {
      if (limit && isNetworkLimit(limit)) {
        void showCodeStep(address, false, limit);
        return;
      }
      if (limit) nextCode.limitCodes(limit);
      void showCodeStep(address, limit === null);
    },
  };
}

export type RecoveryEmailSteps = ReturnType<typeof useRecoveryEmailSteps>;
