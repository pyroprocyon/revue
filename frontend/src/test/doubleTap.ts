import { createEvent, fireEvent } from '@testing-library/react';

const FIRST_TAP = 1000;
const GAP_MS = 200;

function tapAt(button: HTMLElement, timeStamp: number) {
  fireEvent.pointerDown(button, { pointerType: 'touch' });
  const click = createEvent.click(button, { detail: 1 });
  // A busy computer would otherwise put more time between the taps than a finger does.
  Object.defineProperty(click, 'timeStamp', { value: timeStamp });
  fireEvent(button, click);
}

/** Two quick touches in one place. `second` finds the button that the first one put there. */
export async function doubleTap(first: HTMLElement, second: () => HTMLElement | Promise<HTMLElement>) {
  tapAt(first, FIRST_TAP);
  tapAt(await second(), FIRST_TAP + GAP_MS);
}
