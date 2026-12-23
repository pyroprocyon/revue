import type { ReactNode } from 'react';
import { countText } from '../../../shared/ui/cardCount';
import type { Aces } from '../application/aces';
import { JokerFace, QueenFace } from './AceCharacters';
import { jokerStoryText, longestMemoryText } from './acePresentation';

/** One card the learner turned around, and the card they still knew after their longest gap. */
export function AceRecords({ aces }: Readonly<{ aces: Aces }>) {
  const { jokersCaught, bestJoker, longestMemory } = aces;
  if (!bestJoker && !longestMemory) return null;
  return (
    <section
      aria-label="Your records"
      className="ace-records"
      data-pair={Boolean(bestJoker && longestMemory) || undefined}
    >
      {bestJoker && (
        <RecordCard
          title={jokersCaught === 1 ? 'Your first Joker caught' : `One of ${countText(jokersCaught)} Jokers caught`}
          question={bestJoker.question}
          story={jokerStoryText(bestJoker, aces)}
          character={<JokerFace />}
        />
      )}
      {longestMemory && (
        <RecordCard
          title="Your Queen of Hearts"
          question={longestMemory.question}
          story={longestMemoryText(longestMemory)}
          character={<QueenFace />}
        />
      )}
    </section>
  );
}

function RecordCard({
  title,
  question,
  story,
  character,
}: Readonly<{ title: string; question: string; story: string; character: ReactNode }>) {
  return (
    <div className="ace-record rounded-card pearl-card">
      <div className="ace-record-text">
        <h3 className="text-label font-semibold text-accent">{title}</h3>
        <p className="ace-record-question">{question}</p>
        <p className="ace-record-story">{story}</p>
      </div>
      <span className="ace-record-card">{character}</span>
    </div>
  );
}
