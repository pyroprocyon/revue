export const SCROLL_REST_MS = 200;
/** Browsers report a mouse wheel notch as 120 at any zoom, and a touchpad move as three times its pixels. */
const NOTCH = 120;
const TOUCHPAD_RATIO = 3;
/** Chrome on a Mac sends 4 px for one slow notch. */
const SMALLEST_MOVE_PX = 4;

type ScrollEvent = Pick<WheelEvent, 'deltaY' | 'timeStamp'> & { wheelDeltaY?: number };

function notchesIn({ deltaY, wheelDeltaY = 0 }: ScrollEvent) {
  const isTouchpad = wheelDeltaY === -TOUCHPAD_RATIO * deltaY;
  return isTouchpad || wheelDeltaY % NOTCH !== 0 ? 0 : -wheelDeltaY / NOTCH;
}

export function createScrollWheelSteps() {
  let travel = 0;
  let stepsTaken = 0;
  let lastTime = -Infinity;

  return function stepsFor(event: ScrollEvent, pixelsPerCard: number) {
    const direction = Math.sign(event.deltaY);
    if (event.timeStamp - lastTime > SCROLL_REST_MS || direction !== Math.sign(travel)) {
      travel = 0;
      stepsTaken = 0;
    }
    lastTime = event.timeStamp;
    const notches = travel === 0 ? notchesIn(event) : 0;
    if (notches) return notches;

    travel += event.deltaY;
    const distance = Math.abs(travel);
    const steps = distance < SMALLEST_MOVE_PX ? 0 : Math.max(1, Math.round(distance / pixelsPerCard));
    const newSteps = steps - stepsTaken;
    stepsTaken = steps;
    return direction * newSteps;
  };
}
