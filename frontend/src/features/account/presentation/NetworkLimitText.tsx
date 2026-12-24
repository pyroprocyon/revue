import type { NetworkLimit } from '../application/account';
import { nextCodeTime } from './recoveryEmailProblems';

type NetworkLimitTextProps = { limit: NetworkLimit; waitLabel: string | undefined; reason: string };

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
  // Hidden from screen readers, which would otherwise read the alert again every time the wait changes.
  return (
    <>
      {reason} Wait <span aria-hidden="true">{waitLabel},</span>
      <span className="sr-only">a few minutes,</span> or try {anotherConnection}.
    </>
  );
}
