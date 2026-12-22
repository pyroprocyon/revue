import { describe, expect, it } from 'vitest';
import { createScrollWheelSteps } from './scrollWheelSteps';

const CARD = 250;

function cardsMoved(events: { deltaY: number; wheelDeltaY?: number }[], msBetween: number) {
  const stepsFor = createScrollWheelSteps();
  return events.reduce((cards, event, index) => cards + stepsFor({ ...event, timeStamp: index * msBetween }, CARD), 0);
}

const touchpad = (deltas: number[]) => deltas.map((deltaY) => ({ deltaY, wheelDeltaY: -3 * deltaY }));

const zoomedTo = (zoom: number, events: { deltaY: number; wheelDeltaY: number }[]) =>
  events.map(({ deltaY, wheelDeltaY }) => ({ deltaY: deltaY / zoom, wheelDeltaY }));

describe('createScrollWheelSteps', () => {
  it.each([
    ['100% zoom', 100],
    ['150% zoom', 66.7],
  ])('moves one card for each mouse wheel notch at %s', (_zoom, deltaY) => {
    expect(cardsMoved(Array(5).fill({ deltaY, wheelDeltaY: -120 }), 30)).toBe(5);
    expect(cardsMoved([{ deltaY: -deltaY, wheelDeltaY: 120 }], 30)).toBe(-1);
  });

  it('counts notches that the browser joined into one event', () => {
    expect(cardsMoved([{ deltaY: 300, wheelDeltaY: -360 }], 30)).toBe(3);
  });

  it('moves one card for a gentle touchpad swipe', () => {
    expect(cardsMoved(touchpad([4, 12, 30, 40, 32, 20, 11, 6, 3]), 16)).toBe(1);
  });

  it('follows the distance of a long touchpad swipe', () => {
    expect(cardsMoved(touchpad([10, 60, 120, 140, 130, 110, 80, 60, 40, 20, 10]), 16)).toBe(3);
  });

  it('follows the distance of a touchpad swipe on a zoomed page', () => {
    const swipe = touchpad([10, 60, 120, 140, 130, 110, 80, 60, 40, 20, 10]);
    expect(cardsMoved(zoomedTo(1.1, swipe), 16)).toBe(3);
  });

  it('moves one card for each slow, small step', () => {
    expect(cardsMoved(touchpad([4, 4, 4, 4]), 300)).toBe(4);
    expect(cardsMoved([{ deltaY: 5 }, { deltaY: 5 }], 300)).toBe(2);
  });

  it('ignores the tiny move back when fingers leave the touchpad', () => {
    expect(cardsMoved(touchpad([20, 60, 40, 8, -1, -2]), 16)).toBe(1);
  });
});
