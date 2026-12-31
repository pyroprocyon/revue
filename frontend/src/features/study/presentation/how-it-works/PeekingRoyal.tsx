import { useEffect, useState } from 'react';
import type { Royal } from '../acePresentation';
import { RoyalCard } from '../RoyalCard';

const STAYS_LIT_MS = 2000;
/** Drawing both colored cards with the screen blocked it for 119 ms at 4x CPU, so each is drawn on its own while still unseen. */
const DRAWN_AT_SHARE_OF_WAIT = 0.1;

type PeekingRoyalProps = Readonly<{ who: Royal; name: string; wakesAfterMs: number }>;

/** The Queen or the King stays dark, because nobody here has earned them. */
export function PeekingRoyal({ who, name, wakesAfterMs }: PeekingRoyalProps) {
  const [light, setLight] = useState<'waiting' | 'on' | 'off'>('waiting');
  const [taps, setTaps] = useState(0);
  const [hasColors, setHasColors] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setHasColors(true), wakesAfterMs * DRAWN_AT_SHARE_OF_WAIT);
    return () => clearTimeout(timer);
  }, [wakesAfterMs]);

  useEffect(() => {
    if (light === 'off') return;
    const timer =
      light === 'waiting'
        ? setTimeout(() => setLight('on'), wakesAfterMs)
        : setTimeout(() => setLight('off'), STAYS_LIT_MS);
    return () => clearTimeout(timer);
  }, [light, taps, wakesAfterMs]);

  return (
    <button
      type="button"
      aria-label={`Light up ${name}`}
      className="story-card story-royal"
      data-lit={light === 'on' || undefined}
      onClick={() => {
        setLight('on');
        setTaps(taps + 1);
      }}
    >
      <RoyalCard who={who} hasCome={false} />
      {hasColors && (
        <span className="story-royal-colors">
          <span className="story-royal-wipe">
            <RoyalCard who={who} hasCome />
          </span>
        </span>
      )}
    </button>
  );
}
