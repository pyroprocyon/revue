const SPRING_PER_MS = Math.sqrt(210) / 1000;

export type Moving = Readonly<{ position: number; velocity: number }>;

/** One step of a spring that settles on the target without swinging past it. */
export function springToward(target: number, { position, velocity }: Moving, elapsed: number): Moving {
  const distance = position - target;
  const pull = velocity + SPRING_PER_MS * distance;
  const decay = Math.exp(-SPRING_PER_MS * elapsed);
  return {
    position: target + (distance + pull * elapsed) * decay,
    velocity: (velocity - SPRING_PER_MS * pull * elapsed) * decay,
  };
}

export function hasSettled(target: number, { position, velocity }: Moving) {
  return Math.abs(position - target) < 0.002 && Math.abs(velocity) < 0.0001;
}
