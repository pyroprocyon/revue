import { useState, type AnimationEvent } from 'react';

/** Runs an entrance once. Motion left in the page would play again when the session check hides and shows the screen. */
export function useEntranceMotion(startsMoving: () => boolean) {
  const [moving, setMoving] = useState(startsMoving);

  function endMotion({ currentTarget }: AnimationEvent<HTMLElement>) {
    if (!currentTarget.getAnimations?.({ subtree: true }).length) setMoving(false);
  }

  return { moving, startMotion: () => setMoving(true), endMotion };
}
