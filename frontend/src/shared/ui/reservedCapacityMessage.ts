/** Deleted cards still count until their Undo ends. Null when no deletion is holding space. */
export function reservedCapacityMessage(seconds: number | undefined) {
  if (!seconds) return null;
  const countUnit = (value: number, unit: string) => `${value} ${unit}${value === 1 ? '' : 's'}`;
  const minutes = Math.ceil(seconds / 60);
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  const longerWait = [
    ...(hours ? [countUnit(hours, 'hour')] : []),
    ...(remainingMinutes ? [countUnit(remainingMinutes, 'minute')] : []),
  ].join(' and ');
  const wait = seconds <= 60 ? countUnit(seconds, 'second') : longerWait;
  return `Your recent deletion still reserves space for Undo. Try again in ${wait}.`;
}
