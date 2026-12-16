const FRAME_SECONDS = 1 / 60;
const SETTLED_AFTER_RESPONSES = 1.5;

/** Positions, one per frame, of a spring without bounce that starts at the finger's speed in pixels per second. */
export function springPositions(from: number, to: number, speed: number, responseSeconds: number) {
  const frequency = (2 * Math.PI) / responseSeconds;
  const distance = from - to;
  const frames = Math.ceil((responseSeconds * SETTLED_AFTER_RESPONSES) / FRAME_SECONDS);
  const positions = Array.from({ length: frames }, (_, frame) => {
    const seconds = frame * FRAME_SECONDS;
    return to + (distance + (speed + frequency * distance) * seconds) * Math.exp(-frequency * seconds);
  });
  return { positions: [...positions, to], durationMs: frames * FRAME_SECONDS * 1000 };
}
