import type { AccountRetryDeadline } from '../application/account';
import { clockTime } from '../../../shared/localTime';

export const EMAIL_IS_OFF = 'We can’t send emails right now. Try again later.';
export const CODES_SENT_FROM_NETWORK = 'Too many codes were sent from your network today.';
export const NOTHING_DONE = 'your recovery email hasn’t changed';

const HALF_A_MINUTE_MS = 30_000;

/**
 * When codes work again after the day's limit, such as "8:00 AM tomorrow". This device's clock can run a few seconds
 * behind the server's, so the time is rounded to the minute.
 */
export function nextCodeTime({ wall }: AccountRetryDeadline, now = new Date()) {
  const end = new Date(wall + HALF_A_MINUTE_MS);
  const time = clockTime(end);
  return end.toDateString() === now.toDateString() ? time : `${time} tomorrow`;
}

/** Hidden from screen readers, which would otherwise read the changing seconds again and again. */
export function CountedWait({ children }: Readonly<{ children: string }>) {
  return (
    <>
      <span aria-hidden="true">in {children}</span>
      <span className="sr-only">soon</span>
    </>
  );
}
