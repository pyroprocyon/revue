import type { ComponentPropsWithRef, MouseEvent } from 'react';

function ignoreClick(event: MouseEvent) {
  event.preventDefault();
}

/** Stays focusable while it can't be used. Disabling the focused button would send keyboard focus to the page. */
export function FocusKeepingButton({
  unavailable,
  onClick,
  type = 'button',
  ...button
}: Readonly<Omit<ComponentPropsWithRef<'button'>, 'disabled' | 'aria-disabled'> & { unavailable: boolean }>) {
  return <button {...button} type={type} aria-disabled={unavailable} onClick={unavailable ? ignoreClick : onClick} />;
}
