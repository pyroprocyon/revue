type DurationToken =
  | '--duration-press'
  | '--duration-fade'
  | '--duration-spring'
  | '--duration-rise'
  | '--duration-leave'
  | '--duration-sheet'
  | '--duration-flip';

export function motionDuration(token: DurationToken) {
  const value = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
  const amount = Number.parseFloat(value);
  if (Number.isNaN(amount)) return 0;
  return value.endsWith('ms') ? amount : amount * 1000;
}

export function prefersReducedMotion() {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}
