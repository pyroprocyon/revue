import { useContext, useLayoutEffect, useRef } from 'react';
import { InteractionPausedContext } from '../../../shared/ui/FocusRequestContext';
import type { AnswerTimes, Reveal } from '../application/reviews';

const MAX_TIME_MS = 300_000;
const OPENING_CHECK_LIMIT_MS = 1_000;

type Part = { startedAt: number; interrupted: boolean };

const newPart = (): Part => ({ startedAt: performance.now(), interrupted: false });

function timeSpent({ startedAt, interrupted }: Part) {
  return interrupted ? null : Math.min(MAX_TIME_MS, Math.round(performance.now() - startedAt));
}

/**
 * Times the question, then the revealed answer. A part has no time when the learner left the page during it, because
 * Revue can't tell that from thinking. Losing window focus counts, because a learner reading notes in a window beside
 * Revue hasn't hidden the page. Returning counts too, because the card can appear while the learner is already away.
 */
export function useAnswerTimes() {
  const sessionCheckPauses = useContext(InteractionPausedContext);
  const part = useRef<Part | null>(null);
  const revealed = useRef<Reveal>({ revealMs: null, answerTyped: false });

  // This effect comes before the one that starts the first part, so a check already running as the card mounts finds
  // none. The question stays readable during that check, so only a long one spoils the time.
  useLayoutEffect(() => {
    if (!sessionCheckPauses) return;
    if (part.current) {
      part.current.interrupted = true;
      return;
    }
    return () => {
      const opening = part.current;
      if (opening && performance.now() - opening.startedAt > OPENING_CHECK_LIMIT_MS) opening.interrupted = true;
    };
  }, [sessionCheckPauses]);

  useLayoutEffect(() => {
    part.current = newPart();
    const interrupt = () => {
      if (part.current) part.current.interrupted = true;
    };
    document.addEventListener('visibilitychange', interrupt);
    window.addEventListener('blur', interrupt);
    window.addEventListener('focus', interrupt);
    return () => {
      part.current = null;
      document.removeEventListener('visibilitychange', interrupt);
      window.removeEventListener('blur', interrupt);
      window.removeEventListener('focus', interrupt);
    };
  }, []);

  const reveal = (answerTyped: boolean): Reveal => {
    revealed.current = { revealMs: part.current && timeSpent(part.current), answerTyped };
    part.current = newPart();
    return revealed.current;
  };
  /** Call this at the tap that rates the card, not while drawing the rating buttons. */
  const timesAtRating = (): AnswerTimes => ({
    ...revealed.current,
    ratingMs: part.current && timeSpent(part.current),
  });
  return { reveal, timesAtRating };
}
