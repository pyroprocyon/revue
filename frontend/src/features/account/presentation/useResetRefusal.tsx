import { useState } from 'react';
import { SupportLink } from '../../../shared/ui/SupportLink';
import { isNetworkLimit, type ResetRefusal } from '../application/account';
import { NetworkLimitText } from './NetworkLimitText';
import { passwordProblemText } from './passwordProblems';
import { CountedWait } from './recoveryEmailProblems';
import type { NextCode } from './useNextCode';
import { useRetryWait } from './useRetryWait';

type ShownRefusal = Exclude<ResetRefusal, { outcome: 'no-more-codes' }>;

/** Why the server refused the last request of a reset page. The day's limit goes to `nextCode`, which counts it down. */
export function useResetRefusal(nextCode: NextCode, nothingDone: string) {
  const [refusal, setRefusal] = useState<ShownRefusal | null>(null);
  const { waitLabel, startWait } = useRetryWait();

  function refuse(result: ResetRefusal) {
    if (result.outcome === 'no-more-codes') {
      nextCode.limitCodes(result);
      return;
    }
    if (result.outcome === 'busy' || isNetworkLimit(result)) startWait(result.retryDeadline);
    setRefusal(result);
  }

  return {
    refusal: refusal?.outcome ?? null,
    refuse,
    forgetRefusal: () => setRefusal(null),
    waiting: refusal?.outcome === 'busy' && waitLabel !== undefined,
    message: refusal && <RefusalText refusal={refusal} waitLabel={waitLabel} nothingDone={nothingDone} />,
  };
}

type RefusalTextProps = { refusal: ShownRefusal; waitLabel: string | undefined; nothingDone: string };

function RefusalText({ refusal, waitLabel, nothingDone }: Readonly<RefusalTextProps>) {
  if (isNetworkLimit(refusal)) {
    const reason =
      refusal.outcome === 'network-day-limit'
        ? 'Too many codes were asked for from your network today.'
        : 'Too many tries from your network.';
    return <NetworkLimitText limit={refusal} waitLabel={waitLabel} reason={reason} />;
  }
  if (refusal.outcome === 'email-off') {
    return (
      <>
        We can’t send emails right now. Try again later, or{' '}
        <SupportLink className="text-label!">contact support</SupportLink>.
      </>
    );
  }
  if (refusal.outcome !== 'busy') return passwordProblemText(refusal.outcome, { waitLabel, nothingDone });
  if (!waitLabel) return 'Revue was busy. You can try again now.';
  return (
    <>
      Revue is busy. You can try again <CountedWait>{waitLabel}</CountedWait>.
    </>
  );
}
