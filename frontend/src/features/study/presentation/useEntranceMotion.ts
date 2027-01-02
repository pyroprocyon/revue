import { useState, type AnimationEvent } from 'react';

/** Runs an entrance once. Motion left in the page would play again when the session check hides and shows the screen. */
export function useEntranceMotion(startsMoving: () => boolean) {
  const [moving, setMoving] = useState(startsMoving);

  function endMotion({ currentTarget }: AnimationEvent<HTMLElement>) {
    const running = currentTarget.getAnimations?.({ subtree: true }) ?? [];
    // A hover's fade is a transition. It sends no animationend, so waiting for it would leave the entrance on for good.
    if (!running.some((motion) => 'animationName' in motion)) setMoving(false);
  }

  return { moving, startMotion: () => setMoving(true), endMotion };
}
