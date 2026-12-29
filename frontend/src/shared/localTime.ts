/** In the learner's own time zone, on one line. */
export function localTime(date: Date, parts: Intl.DateTimeFormatOptions) {
  return new Intl.DateTimeFormat('en', parts).format(date).replace(/\s/g, '\u00a0');
}

export function clockTime(date: Date) {
  return localTime(date, { hour: 'numeric', minute: '2-digit' });
}
