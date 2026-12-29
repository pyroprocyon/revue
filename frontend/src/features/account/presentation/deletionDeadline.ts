import { clockTime, localTime } from '../../../shared/localTime';

/** Uses the learner's own time zone, because this is a moment to act before, not a Manila study day. */
export function deletionDeadlineText(purgeAfter: string, now = new Date()) {
  const deadline = new Date(purgeAfter);
  const time = clockTime(deadline);
  if (deadline.toDateString() === now.toDateString()) return `today, ${time}`;
  const weekday = localTime(deadline, { weekday: 'short' });
  return `${weekday}, ${localTime(deadline, { month: 'short', day: 'numeric' })}, ${time}`;
}
