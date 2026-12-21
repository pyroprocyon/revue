/** Uses the learner's own time zone, because this is a moment to act before, not a Manila study day. */
export function deletionDeadlineText(purgeAfter: string, now = new Date()) {
  const deadline = new Date(purgeAfter);
  const format = (parts: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat('en', parts).format(deadline).replace(/\s/g, '\u00a0');
  const time = format({ hour: 'numeric', minute: '2-digit' });
  if (deadline.toDateString() === now.toDateString()) return `today, ${time}`;
  return `${format({ weekday: 'short' })}, ${format({ month: 'short', day: 'numeric' })}, ${time}`;
}
