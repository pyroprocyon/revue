import type { NetworkLimit } from '../application/account';
import { nextCodeTime } from './recoveryEmailProblems';

type NetworkLimitTextProps = { limit: NetworkLimit; waitLabel: string | undefined; reason: string };

/**
 * The live time is hidden from screen readers, which would otherwise read the alert again every time it changes. They
 * read a space after hidden text, so the punctuation that follows must be inside it.
 */
export function NetworkWait({ waitLabel, punctuation }: Readonly<{ waitLabel: string; punctuation: ',' | '.' }>) {
  return (
    <>
      <span aria-hidden="true">
        {waitLabel}
        {punctuation}
      </span>
      <span className="sr-only">a few minutes{punctuation}</span>
    </>
  );
}

export function NetworkLimitText({ limit, waitLabel, reason }: Readonly<NetworkLimitTextProps>) {
  if (!waitLabel || !limit.retryDeadline) return 'You can try again now.';
  const anotherConnection = (
    <>
      another connection, such as mobile data or <span className="whitespace-nowrap">Wi-Fi</span>
    </>
  );
  if (limit.outcome === 'network-day-limit') {
    return (
      <>
        {reason} Try {anotherConnection}, or come back after {nextCodeTime(limit.retryDeadline)}.
      </>
    );
  }
  return (
    <>
      {reason} Wait <NetworkWait waitLabel={waitLabel} punctuation="," /> or try {anotherConnection}.
    </>
  );
}
